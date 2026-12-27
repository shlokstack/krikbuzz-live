// The only file that talks to an AI provider: Groq, Gemini, or both.
// Returns null on any problem, and every caller has a plain fallback, so AI can never break the app.

// Groq's free plan limits each model separately, so when one is full we move to the next.
const GROQ_MODELS = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];
const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function createLlm({ groqKey, geminiKey, llmModel }) {
  const own = (list) => (llmModel && llmModel.startsWith('gemini') === list[0].startsWith('gemini') ? [...new Set([llmModel, ...list])] : list);
  const choices = [
    ...(groqKey ? own(GROQ_MODELS).map((model) => ({ model, call: groq })) : []),
    ...(geminiKey ? own([GEMINI_MODEL]).map((model) => ({ model, call: gemini })) : []),
  ];
  const pausedUntil = new Map(); // model -> when we may try it again

  function groq(model, system, user, maxTokens, signal) {
    // The gpt-oss and qwen models think before they answer; we want only the reply.
    const thinking = model.includes('gpt-oss')
      ? { reasoning_effort: 'low', include_reasoning: false }
      : model.includes('qwen') && { reasoning_effort: 'none' };
    return fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', signal,
      headers: { authorization: `Bearer ${groqKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model, temperature: 0.4, max_completion_tokens: maxTokens + 400, ...thinking,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
  }

  function gemini(model, system, user, maxTokens, signal) {
    return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal,
      headers: { 'x-goog-api-key': geminiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens + 400 },
      }),
    });
  }

  return async function ask(system, user, { timeoutMs = 4000, maxTokens = 120 } = {}) {
    const signal = AbortSignal.timeout(timeoutMs);
    for (const { model, call } of choices) {
      if (Date.now() < (pausedUntil.get(model) ?? 0)) continue;
      try {
        const res = await call(model, system, user, maxTokens, signal);
        if (!res.ok) {
          console.warn('AI call failed with status', res.status, model);
          // Over the limit: wait as long as the provider asks. Anything else: rest a minute.
          const wait = Number(res.headers.get('retry-after')) || 60;
          pausedUntil.set(model, Date.now() + wait * 1000);
          continue;
        }
        const data = await res.json();
        const text = call === groq ? data.choices?.[0]?.message?.content : data.candidates?.[0]?.content?.parts?.[0]?.text;
        return text?.trim() || null;
      } catch (e) {
        console.warn('AI call failed:', e.name, model);
        return null;
      }
    }
    return null;
  };
}

// Guard against invented figures: every number the model writes must be one we gave it.
export function onlyKnownNumbers(text, facts) {
  const known = new Set(JSON.stringify(facts).match(/\d+(\.\d+)?/g) ?? []);
  const words = /\b(two|three|five|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|century)\b/i;
  return (text.match(/\d+(\.\d+)?/g) ?? []).every((n) => known.has(n)) && !words.test(text);
}
