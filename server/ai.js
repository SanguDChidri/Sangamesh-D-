// AI module supporting Gemini, Groq, or OpenRouter APIs with strict,
// data-grounded deterministic fallbacks so the app always works cleanly.

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
const GROQ_API_KEY = process.env.GROQ_API_KEY || '';
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.1-8b-instant';
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || '';
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free';

function getActiveProvider() {
  if (GEMINI_API_KEY) return 'gemini';
  if (GROQ_API_KEY) return 'groq';
  if (OPENROUTER_API_KEY) return 'openrouter';
  return 'grounded-local';
}

async function callLLM(systemPrompt, userPrompt, maxTokens = 160) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    if (GEMINI_API_KEY) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { maxOutputTokens: maxTokens, temperature: 0.2 },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return text ? text.trim() : null;
    }

    if (GROQ_API_KEY || OPENROUTER_API_KEY) {
      const isGroq = Boolean(GROQ_API_KEY);
      const url = isGroq
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';
      const apiKey = isGroq ? GROQ_API_KEY : OPENROUTER_API_KEY;
      const model = isGroq ? GROQ_MODEL : OPENROUTER_MODEL;

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          max_tokens: maxTokens,
          temperature: 0.2,
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content;
      return text ? text.trim() : null;
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// ---------- M6a: Ball-by-ball one-line AI commentary ----------
function fallbackCommentary(ball) {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    const how = ball.wicketType ? ` (${ball.wicketType})` : '';
    return `${overLabel}: WICKET! ${ball.bowler} removes ${ball.dismissedPlayer || ball.batter}${how}.`;
  }
  if (ball.extraType === 'wide') {
    return `${overLabel}: Wide ball from ${ball.bowler} to ${ball.batter}, ${ball.totalRuns} extra run${ball.totalRuns === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'noball') {
    return `${overLabel}: No-ball from ${ball.bowler}; ${ball.batter} picks up ${ball.runsOffBat} off the bat (${ball.totalRuns} total).`;
  }
  if (ball.runsOffBat === 6) {
    return `${overLabel}: SIX! ${ball.batter} launches ${ball.bowler} for a maximum.`;
  }
  if (ball.runsOffBat === 4) {
    return `${overLabel}: FOUR! ${ball.batter} cracks ${ball.bowler} to the boundary.`;
  }
  if (ball.runsOffBat === 0) {
    return `${overLabel}: Dot ball from ${ball.bowler} to ${ball.batter}, no run.`;
  }
  if (ball.runsOffBat === 1) {
    return `${overLabel}: ${ball.batter} works ${ball.bowler} for a single.`;
  }
  return `${overLabel}: ${ball.batter} takes ${ball.runsOffBat} runs off ${ball.bowler}.`;
}

async function generateBallCommentary(ball) {
  if (getActiveProvider() !== 'grounded-local') {
    const systemPrompt =
      'You are a concise cricket commentator. Write EXACTLY one lively line (max 20 words) describing ONLY the given ball JSON. Do not invent any field, crowd reaction, shot direction, or previous ball details not in the JSON.';
    const payload = {
      over: `${ball.over - 1}.${ball.ballInOver}`,
      batter: ball.batter,
      bowler: ball.bowler,
      runsOffBat: ball.runsOffBat,
      extras: ball.extras,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
    };
    const llmText = await callLLM(systemPrompt, JSON.stringify(payload), 60);
    if (llmText) {
      return llmText.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    }
  }
  return fallbackCommentary(ball);
}

// ---------- M5: Chat Moderation ----------
const ABUSIVE_PATTERNS = [
  /\b(idiot|idiots|moron|stupid|dumbass|loser|scumbag|trash|pathetic)\b/i,
  /\b(fuck|fucking|fucker|shit|bullshit|bitch|asshole|bastard|dick|cock|pussy|cunt|whore|slut)\b/i,
  /\b(madarchod|behenchod|bhosdike|chutiya|gaandu|harami|kutta|kamina|mc|bc)\b/i,
  /\b(kill yourself|kys|die|murder|rape|terrorist|nigger|faggot|retard|retarded)\b/i,
  /\b(hate\s+you|shut\s+the\s+fuck|go\s+to\s+hell|piece\s+of\s+shit)\b/i,
];

async function moderateMessage(text) {
  const clean = String(text || '').trim();
  if (!clean) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }
  if (clean.length > 300) {
    return { allowed: false, reason: 'Message must be 300 characters or fewer.' };
  }

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(clean)) {
      return {
        allowed: false,
        reason: 'Message blocked by AI moderation for abusive or disrespectful language.',
      };
    }
  }

  if (getActiveProvider() !== 'grounded-local') {
    const verdict = await callLLM(
      'You are a strict chat moderator for a family-friendly live cricket fan chat. Reply with ONLY "ALLOW" or "BLOCK: <short reason>". Block insults, profanity, harassment, hate speech, threats, or slurs in English or Hindi/Hinglish.',
      `Message: ${clean}`,
      25
    );
    if (verdict && verdict.toUpperCase().startsWith('BLOCK')) {
      const reason = verdict.replace(/^BLOCK\s*:?\s*/i, '').trim() || 'Abusive or inappropriate message.';
      return { allowed: false, reason: `Message blocked by AI moderation: ${reason}` };
    }
  }

  return { allowed: true };
}

// ---------- M6b: Grounded "Ask the match" ----------
function fallbackAskAnswer(question, stats) {
  const q = String(question || '').toLowerCase().trim();

  if (!stats) {
    return "I don't have any stored match data to answer that right now.";
  }

  // Refuse off-topic / future / unanswerable questions explicitly
  const unanswerable = /\b(weather|rain|forecast|pitch report|who will win|predict|prediction|toss|umpire|referee|stadium|venue|crowd|attendance|ticket|salary|net worth|girlfriend|wife|age|birthday|height|injury|news|ipl auction|next match|world cup history|stock|crypto|politics|president|prime minister|recipe|joke|code|python)\b/i;
  if (unanswerable.test(q)) {
    return "I can only answer questions from the stored live match data (scores, overs, run rate, batters, bowlers, boundaries, extras, and wickets). That information isn't in the match data.";
  }

  const currentInn = stats.currentInnings === 2 ? stats.innings2 : stats.innings1;
  const totalBalls = stats.innings1.overs !== '0.0' || stats.innings2.overs !== '0.0';
  if (!totalBalls) {
    return 'No balls have been bowled in this match yet, so there are no player or scoring stats to report.';
  }

  // Top scorer / most runs
  if (/(top\s*scorer|highest\s*scorer|most\s*runs|leading\s*run|best\s*batter|who\s*scored\s*most)/.test(q)) {
    if (!stats.topScorer) return 'No batters have scored yet.';
    const t = stats.topScorer;
    return `${t.name} (${t.team}) is the top scorer with ${t.runs} run${t.runs === 1 ? '' : 's'} off ${t.balls} ball${t.balls === 1 ? '' : 's'} (SR ${t.strikeRate}, ${t.fours} fours, ${t.sixes} sixes).`;
  }

  // Top wicket taker / best bowler
  if (/(top\s*wicket|most\s*wicket|best\s*bowler|leading\s*wicket|who\s*took\s*most\s*wicket|purple\s*cap)/.test(q)) {
    if (!stats.topWicketTaker || stats.topWicketTaker.wickets === 0) {
      return 'No wickets have fallen yet in the current match.';
    }
    const b = stats.topWicketTaker;
    return `${b.name} (${b.team}) is the top wicket-taker with ${b.wickets} wicket${b.wickets === 1 ? '' : 's'} for ${b.runs} runs in ${b.overs} overs (econ ${b.economy}).`;
  }

  // Fours / sixes / boundaries
  if (/(how\s*many\s*six|total\s*six|number\s*of\s*six|\bsixes\b)/.test(q)) {
    return `There have been ${stats.totalSixes} six${stats.totalSixes === 1 ? '' : 'es'} in this match (${stats.innings1.team}: ${stats.innings1.sixes}, ${stats.innings2.team}: ${stats.innings2.sixes}).`;
  }
  if (/(how\s*many\s*four|total\s*four|number\s*of\s*four|\bfours\b)/.test(q)) {
    return `There have been ${stats.totalFours} four${stats.totalFours === 1 ? '' : 's'} in this match (${stats.innings1.team}: ${stats.innings1.fours}, ${stats.innings2.team}: ${stats.innings2.fours}).`;
  }
  if (/boundar/.test(q)) {
    return `Total boundaries so far: ${stats.totalFours} fours and ${stats.totalSixes} sixes (${stats.totalFours + stats.totalSixes} total).`;
  }

  // Extras
  if (/extra|wide|no.?ball/.test(q)) {
    return `Total extras conceded in this match: ${stats.totalExtras} (${stats.innings1.team} innings: ${stats.innings1.extras}, ${stats.innings2.team} innings: ${stats.innings2.extras}).`;
  }

  // Run rate / overs / target / score
  if (/run\s*rate|\bcrr\b|\brrr\b/.test(q)) {
    const base = `${stats.battingTeam} has a current run rate of ${currentInn.runRate} at ${currentInn.runs}/${currentInn.wickets} in ${currentInn.overs} overs.`;
    if (stats.target != null && stats.currentInnings === 2) {
      const needed = Math.max(0, stats.target - currentInn.runs);
      return `${base} Target is ${stats.target} (${needed} needed).`;
    }
    return base;
  }

  if (/target|need|chase/.test(q)) {
    if (stats.target == null) {
      return `The 1st innings is still in progress (${stats.innings1.team}: ${stats.innings1.runs}/${stats.innings1.wickets} in ${stats.innings1.overs} overs), so no target has been set yet.`;
    }
    const needed = Math.max(0, stats.target - stats.innings2.runs);
    return `Target is ${stats.target}. ${stats.innings2.team} is ${stats.innings2.runs}/${stats.innings2.wickets} in ${stats.innings2.overs} overs (${needed} runs needed).`;
  }

  if (/last\s*ball|recent\s*ball|latest\s*ball|previous\s*ball/.test(q)) {
    if (!stats.lastBall) return 'No balls recorded yet.';
    const lb = stats.lastBall;
    if (lb.isWicket) {
      return `Last ball (${lb.over - 1}.${lb.ballInOver}): WICKET! ${lb.bowler} dismissed ${lb.dismissedPlayer || lb.batter}${lb.wicketType ? ` (${lb.wicketType})` : ''}.`;
    }
    return `Last ball (${lb.over - 1}.${lb.ballInOver}): ${lb.bowler} to ${lb.batter} — ${lb.totalRuns} run${lb.totalRuns === 1 ? '' : 's'}${lb.extraType ? ` (${lb.extraType})` : ''}.`;
  }

  // Specific over question e.g. "over 2"
  const overMatch = q.match(/over\s*(\d+)/);
  if (overMatch) {
    const overNum = Number(overMatch[1]);
    const inn1Runs = stats.innings1.overRuns[overNum];
    const inn2Runs = stats.innings2.overRuns[overNum];
    const parts = [];
    if (inn1Runs !== undefined) parts.push(`${stats.teamA} scored ${inn1Runs} runs`);
    if (inn2Runs !== undefined) parts.push(`${stats.teamB} scored ${inn2Runs} runs`);
    if (parts.length > 0) return `In over ${overNum}: ${parts.join('; ')}.`;
    return `Over ${overNum} has not been bowled yet in the current match.`;
  }

  // Wickets
  if (/wicket/.test(q)) {
    return `${stats.battingTeam} has lost ${currentInn.wickets} wicket${currentInn.wickets === 1 ? '' : 's'} at ${currentInn.runs}/${currentInn.wickets} (${currentInn.overs} overs).`;
  }

  // General score / status / summary
  if (/(score|status|match|summary|who is winning|batting|over)/.test(q)) {
    let ans = `${stats.matchTitle}: ${stats.teamA} ${stats.innings1.runs}/${stats.innings1.wickets} (${stats.innings1.overs} ov, RR ${stats.innings1.runRate}).`;
    if (stats.currentInnings === 2 || stats.innings2.runs > 0 || stats.innings2.wickets > 0) {
      ans += ` ${stats.teamB} ${stats.innings2.runs}/${stats.innings2.wickets} (${stats.innings2.overs} ov, RR ${stats.innings2.runRate}).`;
    }
    if (stats.resultText) ans += ` Result: ${stats.resultText}.`;
    else if (stats.target != null) ans += ` Target: ${stats.target}.`;
    return ans;
  }

  // Default: refuse if question cannot be matched to known stored stats
  return `I can only answer factual questions directly from the stored match data (score, run rate, overs, top scorer, top wicket-taker, boundaries, extras, target, or last ball). Current score: ${stats.battingTeam} ${currentInn.runs}/${currentInn.wickets} (${currentInn.overs} ov).`;
}

async function answerMatchQuestion(question, stats) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ) {
    return { answer: 'Please ask a question about the match.', source: 'validation' };
  }

  const provider = getActiveProvider();
  if (provider !== 'grounded-local') {
    const systemPrompt = `You are "Ask the Match", a strictly grounded cricket stats assistant for Krikbuzz Live.
Rules:
1. Answer ONLY using exact numbers and names present in the JSON match data provided below.
2. NEVER invent, estimate, or hallucinate any number, player, venue, weather, or prediction.
3. If the question cannot be answered from the provided JSON data, politely refuse and state what data is available.
4. Keep the answer to 1–3 concise sentences.`;
    const userPrompt = `Match Data JSON:\n${JSON.stringify(stats)}\n\nQuestion: ${cleanQ}`;
    const llmAnswer = await callLLM(systemPrompt, userPrompt, 180);
    if (llmAnswer) {
      return { answer: llmAnswer, source: provider };
    }
  }

  return { answer: fallbackAskAnswer(cleanQ, stats), source: 'grounded-local' };
}

// ---------- G2: Innings Summary with 3 highlights ----------
function fallbackInningsSummary(inningsEnded) {
  const s = inningsEnded.stats;
  const highlights = [];

  highlights.push(
    `${inningsEnded.battingTeam} posted ${inningsEnded.runs}/${inningsEnded.wickets} in ${inningsEnded.overs} overs (RR ${s.runRate}).`
  );

  if (s.batters.length > 0) {
    const top = s.batters[0];
    highlights.push(
      `Top batter: ${top.name} scored ${top.runs} off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`
    );
  } else {
    highlights.push(`Boundary count: ${s.fours} fours and ${s.sixes} sixes in the innings.`);
  }

  if (s.bowlers.length > 0 && s.bowlers[0].wickets > 0) {
    const topB = s.bowlers[0];
    highlights.push(
      `Bowling standout: ${topB.name} took ${topB.wickets}/${topB.runs} in ${topB.overs} overs.`
    );
  } else {
    highlights.push(
      `Attack summary: ${s.fours} fours, ${s.sixes} sixes, and ${s.extras} extras conceded.`
    );
  }

  return highlights.slice(0, 3);
}

async function generateInningsSummary(inningsEnded) {
  if (getActiveProvider() !== 'grounded-local') {
    const prompt = {
      team: inningsEnded.battingTeam,
      innings: inningsEnded.innings,
      runs: inningsEnded.runs,
      wickets: inningsEnded.wickets,
      overs: inningsEnded.overs,
      runRate: inningsEnded.stats.runRate,
      fours: inningsEnded.stats.fours,
      sixes: inningsEnded.stats.sixes,
      extras: inningsEnded.stats.extras,
      topBatters: inningsEnded.stats.batters.slice(0, 3),
      topBowlers: inningsEnded.stats.bowlers.slice(0, 3),
    };
    const text = await callLLM(
      'Return a JSON array of EXACTLY 3 concise cricket innings highlight strings using ONLY numbers present in the JSON. No markdown fences.',
      JSON.stringify(prompt),
      200
    );
    if (text) {
      try {
        const parsed = JSON.parse(text.replace(/```json|```/g, '').trim());
        if (Array.isArray(parsed) && parsed.length >= 3) {
          return parsed.slice(0, 3).map((x) => String(x));
        }
      } catch {
        // Fall through to deterministic summary
      }
    }
  }
  return fallbackInningsSummary(inningsEnded);
}

module.exports = {
  getActiveProvider,
  generateBallCommentary,
  moderateMessage,
  answerMatchQuestion,
  generateInningsSummary,
};
