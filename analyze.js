let aiProvider;

function getProvider() {
  if (aiProvider) return aiProvider;

  if (process.env.ANTHROPIC_API_KEY) {
    const Anthropic = require("@anthropic-ai/sdk");
    const client = new Anthropic();
    aiProvider = {
      name: "anthropic",
      call: async (prompt) => {
        const msg = await client.messages.create({
          model: "claude-sonnet-4-6",
          max_tokens: 4096,
          messages: [{ role: "user", content: prompt }],
        });
        return msg.content[0].text;
      },
    };
  } else if (process.env.GEMINI_API_KEY) {
    aiProvider = {
      name: "gemini",
      call: async (prompt) => {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.7, maxOutputTokens: 4096 },
            }),
          },
        );
        if (!res.ok) throw new Error(`Gemini error: ${res.status}`);
        const data = await res.json();
        return data.candidates[0].content.parts[0].text;
      },
    };
  } else {
    throw new Error(
      "Configura GEMINI_API_KEY ou ANTHROPIC_API_KEY no ficheiro .env",
    );
  }

  console.log(`IA: a usar ${aiProvider.name}`);
  return aiProvider;
}

async function scrapePost(url) {
  const cleanUrl = url.split("?")[0];
  const res = await fetch(
    `https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items?token=${process.env.APIFY_TOKEN}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        directUrls: [cleanUrl],
        resultsType: "posts",
        resultsLimit: 1,
      }),
    },
  );

  if (!res.ok) throw new Error(`Apify error: ${res.status}`);
  const data = await res.json();
  if (!data.length) throw new Error("Post não encontrado");
  return data[0];
}

async function scrapeProfile(username) {
  const res = await fetch(
    `https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items?token=${process.env.APIFY_TOKEN}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        usernames: [username],
        resultsType: "posts",
        resultsLimit: 12,
      }),
    },
  );

  if (!res.ok) throw new Error(`Apify error: ${res.status}`);
  const data = await res.json();
  if (!data.length) throw new Error("Perfil não encontrado");
  return data;
}

async function analyzeWithAI(postData, userNiche) {
  const niche = userNiche || "gestão de redes sociais";
  const prompt = `Analisa este post de Instagram e dá-me uma análise estratégica completa.

DADOS DO POST:
- Autor: ${postData.ownerFullName} (@${postData.ownerUsername})
- Tipo: ${postData.productType === "clips" ? "Reel" : postData.type}
- Duração: ${postData.videoDuration ? postData.videoDuration + "s" : "N/A"}
- Likes: ${postData.likesCount || 0}
- Comentários: ${postData.commentsCount || 0}
- Plays: ${postData.videoPlayCount || 0}
- Views: ${postData.videoViewCount || 0}
- Hashtags: ${JSON.stringify(postData.hashtags || [])}
- Áudio: ${postData.musicInfo?.song_name || "N/A"}
- Caption: ${postData.caption || "(sem caption)"}

RESPONDE em JSON com esta estrutura exacta:
{
  "score": <1-10>,
  "hook": {
    "text": "<primeira linha da caption>",
    "rating": "<fraco|medio|bom|excelente>",
    "why": "<porque funciona ou não>"
  },
  "structure": {
    "pattern": "<nome do padrão usado: ex. Dor→Solução, Storytelling, Lista, Polémico, etc>",
    "breakdown": ["<passo 1>", "<passo 2>", "..."]
  },
  "what_works": ["<ponto 1>", "<ponto 2>", "<ponto 3>"],
  "what_to_improve": ["<ponto 1>"],
  "engagement_analysis": "<análise do ratio likes/plays/comentários>",
  "cta_analysis": "<análise do call-to-action usado>",
  "replicable_template": "<estrutura genérica que se pode copiar>",
  "adaptation": {
    "niche": "${niche}",
    "example_caption": "<exemplo de caption adaptada ao nicho do utilizador seguindo a mesma estrutura>"
  },
  "key_takeaways": ["<lição 1>", "<lição 2>", "<lição 3>"]
}

Responde APENAS com o JSON, sem markdown nem texto extra.`;

  const provider = getProvider();
  const raw = await provider.call(prompt);
  const text = raw
    .replace(/```json\s*/g, "")
    .replace(/```\s*/g, "")
    .trim();
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("AI não devolveu JSON válido");
  let jsonStr = jsonMatch[0];
  jsonStr = jsonStr.replace(/,\s*}/g, "}").replace(/,\s*]/g, "]");
  try {
    return JSON.parse(jsonStr);
  } catch {
    const cleaned = jsonStr.replace(/[\x00-\x1f]/g, " ");
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      console.error("JSON parse failed, raw:", raw.substring(0, 500));
      throw new Error("AI devolveu JSON inválido: " + e.message);
    }
  }
}

module.exports = { scrapePost, scrapeProfile, analyzeWithAI };
