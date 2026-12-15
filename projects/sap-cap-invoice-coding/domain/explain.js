'use strict';

// Gemini receives aggregate counts only. It has no access to account assignments.
async function explain(result, env = process.env, request = fetch) {
  const { VERTEX_PROJECT: project, VERTEX_MODEL: model, VERTEX_TOKEN: token } = env;
  if (!project || !model || !token || result.decision !== 'SUGGEST') return result;
  const url = 'https://aiplatform.googleapis.com/v1/projects/' + encodeURIComponent(project)
    + '/locations/global/publishers/google/models/' + encodeURIComponent(model) + ':generateContent';
  const prompt = 'Explain in one concise sentence for an accounts payable clerk why a historical '
    + 'majority is useful but still needs verification. Do not mention specific numbers, '
    + 'codes or suppliers. This suggestion matched ' + result.matching + ' out of '
    + result.eligible + ' eligible entries.';
  try {
    const response = await request(url, {
      method: 'POST', signal: AbortSignal.timeout(5000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{text: prompt}] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 1024 } })
    });
    if (!response.ok) return result;
    const payload = await response.json();
    const sentence = payload.candidates?.[0]?.content?.parts?.find(p => !p.thought)?.text?.trim();
    if (!sentence || sentence.length > 280 || /\d/.test(sentence)) return result;
    return { ...result, source: 'Gemini on Vertex AI', explanation: sentence };
  } catch {
    return result;
  }
}

module.exports = { explain };
