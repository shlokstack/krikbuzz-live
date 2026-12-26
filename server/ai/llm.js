// The only file that talks to an AI provider. Groq or Gemini, whichever key is set.
// Returns null on any problem, and every caller has a plain fallback, so AI can never break the app.
export function createLlm({ groqKey, geminiKey, llmModel }) {
  if (!groqKey && !geminiKey) return async () => null;
  let pausedUntil = 0; // set when the provider says we are over the limit

  return async function ask(system, user, { timeoutMs = 4000, maxTokens = 120 } = {}) {
    if (Date.now() < pausedUntil) return null;
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      let res;
      if (groqKey) {
        res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST', signal,
          headers: { authorization: `Bearer ${groqKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            // gpt-oss thinks before it answers, so leave room for that on top of the reply.
            model: llmModel || 'openai/gpt-oss-20b', temperature: 0.4, max_completion_tokens: maxTokens + 400,
            ...((llmModel || 'openai/gpt-oss-20b').includes('gpt-oss') && { reasoning_effort: 'low', include_reasoning: false }),
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          }),
        });
      } else {
        const model = llmModel || 'gemini-3.5-flash-lite';
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST', signal,
          headers: { 'x-goog-api-key': geminiKey, 'content-type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens + 400 },
          }),
        });
      }
      if (res.status === 429) pausedUntil = Date.now() + 20000;
      if (!res.ok) {
        console.warn('AI call failed with status', res.status);
        return null;
      }
      const data = await res.json();
      const text = groqKey ? data.choices?.[0]?.message?.content : data.candidates?.[0]?.content?.parts?.[0]?.text;
      return text?.trim() || null;
    } catch (e) {
      console.warn('AI call failed:', e.name);
      return null;
    }
  };
}

// Guard against invented figures: every number the model writes must be one we gave it.
export function onlyKnownNumbers(text, facts) {
  const known = new Set(JSON.stringify(facts).match(/\d+(\.\d+)?/g) ?? []);
  const words = /\b(two|three|five|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|century)\b/i;
  return (text.match(/\d+(\.\d+)?/g) ?? []).every((n) => known.has(n)) && !words.test(text);
}
