require("dotenv").config();
const express = require("express");
const path = require("path");
const db = require("./db");
const { scrapePost, scrapeProfile, analyzeWithAI } = require("./analyze");

const app = express();
const PORT = process.env.PORT || 3053;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Analyze a single post/reel
app.post("/api/analyze", async (req, res) => {
  try {
    const { url, niche } = req.body;
    if (!url) return res.status(400).json({ error: "URL é obrigatório" });

    const existing = db
      .prepare("SELECT * FROM analyses WHERE url LIKE ?")
      .get(`%${url.split("?")[0].split("/").filter(Boolean).pop()}%`);
    if (existing) {
      return res.json({
        ...existing,
        ai_analysis: JSON.parse(existing.ai_analysis || "{}"),
        hashtags: JSON.parse(existing.hashtags || "[]"),
        duplicate: true,
      });
    }

    const postData = await scrapePost(url);
    const aiAnalysis = await analyzeWithAI(postData, niche);

    const stmt = db.prepare(`
      INSERT INTO analyses (url, shortcode, author_username, author_name, post_type, caption,
        likes, comments_count, plays, views, duration, hashtags, audio_name,
        thumbnail_url, video_url, score, ai_analysis, raw_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      url.split("?")[0],
      postData.shortCode,
      postData.ownerUsername,
      postData.ownerFullName,
      postData.productType === "clips" ? "Reel" : postData.type,
      postData.caption,
      postData.likesCount || 0,
      postData.commentsCount || 0,
      postData.videoPlayCount || 0,
      postData.videoViewCount || 0,
      postData.videoDuration || null,
      JSON.stringify(postData.hashtags || []),
      postData.musicInfo?.song_name || null,
      postData.displayUrl,
      postData.videoUrl || null,
      aiAnalysis.score,
      JSON.stringify(aiAnalysis),
      JSON.stringify(postData),
    );

    res.json({
      id: result.lastInsertRowid,
      url: url.split("?")[0],
      shortcode: postData.shortCode,
      author_username: postData.ownerUsername,
      author_name: postData.ownerFullName,
      post_type: postData.productType === "clips" ? "Reel" : postData.type,
      caption: postData.caption,
      likes: postData.likesCount || 0,
      comments_count: postData.commentsCount || 0,
      plays: postData.videoPlayCount || 0,
      views: postData.videoViewCount || 0,
      duration: postData.videoDuration || null,
      hashtags: postData.hashtags || [],
      audio_name: postData.musicInfo?.song_name || null,
      thumbnail_url: postData.displayUrl,
      score: aiAnalysis.score,
      ai_analysis: aiAnalysis,
    });
  } catch (err) {
    console.error("Analyze error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Scan a competitor profile (latest 12 posts)
app.post("/api/scan-profile", async (req, res) => {
  try {
    const { username, niche } = req.body;
    if (!username)
      return res.status(400).json({ error: "Username é obrigatório" });

    const clean = username.replace("@", "").trim();
    const posts = await scrapeProfile(clean);

    const sorted = posts.sort(
      (a, b) => (b.likesCount || 0) - (a.likesCount || 0),
    );
    const top3 = sorted.slice(0, 3);

    const results = [];
    for (const post of top3) {
      const existing = db
        .prepare("SELECT * FROM analyses WHERE shortcode = ?")
        .get(post.shortCode);
      if (existing) {
        results.push({
          ...existing,
          ai_analysis: JSON.parse(existing.ai_analysis || "{}"),
          skipped: true,
        });
        continue;
      }

      const aiAnalysis = await analyzeWithAI(post, niche);

      const stmt = db.prepare(`
        INSERT INTO analyses (url, shortcode, author_username, author_name, post_type, caption,
          likes, comments_count, plays, views, duration, hashtags, audio_name,
          thumbnail_url, video_url, score, ai_analysis, raw_data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const result = stmt.run(
        post.url,
        post.shortCode,
        post.ownerUsername,
        post.ownerFullName,
        post.productType === "clips" ? "Reel" : post.type,
        post.caption,
        post.likesCount || 0,
        post.commentsCount || 0,
        post.videoPlayCount || 0,
        post.videoViewCount || 0,
        post.videoDuration || null,
        JSON.stringify(post.hashtags || []),
        post.musicInfo?.song_name || null,
        post.displayUrl,
        post.videoUrl || null,
        aiAnalysis.score,
        JSON.stringify(aiAnalysis),
        JSON.stringify(post),
      );

      results.push({
        id: result.lastInsertRowid,
        author_username: post.ownerUsername,
        author_name: post.ownerFullName,
        post_type: post.productType === "clips" ? "Reel" : post.type,
        caption: post.caption,
        likes: post.likesCount || 0,
        comments_count: post.commentsCount || 0,
        plays: post.videoPlayCount || 0,
        score: aiAnalysis.score,
        ai_analysis: aiAnalysis,
      });
    }

    // Upsert competitor
    db.prepare(
      `INSERT INTO competitors (username, name) VALUES (?, ?)
       ON CONFLICT(username) DO UPDATE SET name = excluded.name`,
    ).run(clean, posts[0]?.ownerFullName || clean);

    res.json({ username: clean, total_posts: posts.length, top3: results });
  } catch (err) {
    console.error("Scan error:", err);
    res.status(500).json({ error: err.message });
  }
});

// List all analyses
app.get("/api/analyses", (req, res) => {
  const rows = db
    .prepare("SELECT * FROM analyses ORDER BY created_at DESC")
    .all();
  res.json(
    rows.map((r) => ({
      ...r,
      ai_analysis: JSON.parse(r.ai_analysis || "{}"),
      hashtags: JSON.parse(r.hashtags || "[]"),
    })),
  );
});

// Delete analysis
app.delete("/api/analyses/:id", (req, res) => {
  db.prepare("DELETE FROM analyses WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// List competitors
app.get("/api/competitors", (req, res) => {
  const rows = db
    .prepare("SELECT * FROM competitors WHERE active = 1 ORDER BY username")
    .all();
  res.json(rows);
});

// Add competitor
app.post("/api/competitors", (req, res) => {
  const { username, notes } = req.body;
  const clean = username.replace("@", "").trim();
  try {
    db.prepare("INSERT INTO competitors (username, notes) VALUES (?, ?)").run(
      clean,
      notes || null,
    );
    res.json({ ok: true, username: clean });
  } catch (err) {
    if (err.message.includes("UNIQUE"))
      return res.json({ ok: true, username: clean, existing: true });
    throw err;
  }
});

// Delete competitor
app.delete("/api/competitors/:id", (req, res) => {
  db.prepare("DELETE FROM competitors WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`ContentSpy a correr em http://localhost:${PORT}`);
});
