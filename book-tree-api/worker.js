
/**
 * ============================================================
 * ALON HISTORYVERSE 24
 * BOOK TREE API WORKER
 * File: book-tree-api/worker.js
 * Creator: Baba Thecno Guru
 * Version: 1.0.0
 *
 * Independent Book Tree API
 * Database: alon-historyverse-24-book-tree-db
 * Binding: DB
 *
 * Features:
 * - Firebase Authentication
 * - Public published book reading
 * - Authenticated book submission
 * - Admin approval / rejection
 * - Owner book deletion
 * - Likes and comments
 * - Chapter management
 * ============================================================
 */

const PROJECT_ID = "historyverse-fc8bb-eb809";

const ALLOWED_ORIGINS = new Set([
  "https://babathecnoguru.github.io",
  "https://alon-historyverse-24.com",
  "https://www.alon-historyverse-24.com"
]);

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...JSON_HEADERS,
      ...headers
    }
  });
}

function getCorsHeaders(request) {
  const origin = request.headers.get("Origin") || "";

  if (!ALLOWED_ORIGINS.has(origin)) {
    return {};
  }

  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function base64UrlDecode(value) {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = normalized.padEnd(
    Math.ceil(normalized.length / 4) * 4,
    "="
  );

  return Uint8Array.from(
    atob(padded),
    character => character.charCodeAt(0)
  );
}

function decodeJwtPart(value) {
  return JSON.parse(
    new TextDecoder().decode(base64UrlDecode(value))
  );
}

async function verifyFirebaseToken(token) {
  const parts = token.split(".");

  if (parts.length !== 3) {
    throw new Error("Invalid authentication token.");
  }

  const header = decodeJwtPart(parts[0]);
  const payload = decodeJwtPart(parts[1]);

  if (
    header.alg !== "RS256" ||
    !header.kid ||
    typeof payload.sub !== "string" ||
    !payload.sub
  ) {
    throw new Error("Invalid authentication token.");
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    payload.aud !== PROJECT_ID ||
    payload.iss !==
      `https://securetoken.google.com/${PROJECT_ID}` ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= now ||
    !Number.isFinite(payload.iat) ||
    payload.iat > now ||
    payload.iat < 0 ||
    payload.sub.length > 128
  ) {
    throw new Error("Authentication token expired or invalid.");
  }

  const response = await fetch(FIREBASE_JWKS_URL, {
    cf: {
      cacheTtl: 3600,
      cacheEverything: true
    }
  });

  if (!response.ok) {
    throw new Error("Unable to verify authentication.");
  }

  const keySet = await response.json();
  const jwk = keySet.keys?.find(
    key => key.kid === header.kid && key.kty === "RSA"
  );

  if (!jwk) {
    throw new Error("Authentication signing key not found.");
  }

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256"
    },
    false,
    ["verify"]
  );

  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    base64UrlDecode(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );

  if (!valid) {
    throw new Error("Authentication signature invalid.");
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === "string"
      ? payload.email.slice(0, 254)
      : "",
    name: typeof payload.name === "string"
      ? payload.name.slice(0, 120)
      : ""
  };
}

async function authenticate(request) {
  const authorization =
    request.headers.get("Authorization") || "";

  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    throw new Error("Login required.");
  }

  return verifyFirebaseToken(match[1]);
}

async function requireAdmin(env, user) {
  const result = await env.DB.prepare(
    `SELECT uid FROM admin_users
     WHERE uid = ? AND active = 1
     LIMIT 1`
  ).bind(user.uid).first();

  if (!result) {
    throw new Error("Admin permission required.");
  }

  return true;
}

function cleanText(value, maxLength = 5000) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function validHttpUrl(value) {
  if (!value) return "";

  try {
    const url = new URL(value);

    if (
      url.protocol !== "https:" &&
      url.protocol !== "http:"
    ) {
      return "";
    }

    return url.href.slice(0, 2000);
  } catch {
    return "";
  }
}

function makeBookId() {
  return "AH24-BOOK-" +
    crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
}

function makeCommentId() {
  return "AH24-COMMENT-" +
    crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
}

async function readJson(request) {
  const length = Number(request.headers.get("Content-Length") || 0);

  if (length > 1_000_000) {
    throw new Error("Request is too large.");
  }

  const data = await request.json();

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid request data.");
  }

  return data;
}

async function getBook(env, id, includePrivate = false) {
  const query = includePrivate
    ? `SELECT * FROM books WHERE id = ?`
    : `SELECT * FROM books WHERE id = ? AND status = 'published'`;

  return env.DB.prepare(query).bind(id).first();
}

async function getChapters(env, bookId) {
  const result = await env.DB.prepare(
    `SELECT id, chapter_number, chapter_title, chapter_content
     FROM book_chapters
     WHERE book_id = ?
     ORDER BY chapter_number ASC`
  ).bind(bookId).all();

  return result.results || [];
}

async function bookDetails(env, book) {
  const chapters = await getChapters(env, book.id);

  return {
    ...book,
    chapters
  };
}

async function listBooks(env, url, adminMode = false) {
  const search = cleanText(url.searchParams.get("q"), 120);
  const subject = cleanText(url.searchParams.get("subject"), 120);
  const topic = cleanText(url.searchParams.get("topic"), 120);

  let status = "published";

  if (adminMode) {
    const requested = url.searchParams.get("status");

    if (["pending", "published", "rejected"].includes(requested)) {
      status = requested;
    }
  }

  let sql = `SELECT * FROM books WHERE status = ?`;
  const values = [status];

  if (search) {
    sql += ` AND (
      title LIKE ? OR subject LIKE ? OR topic LIKE ?
      OR description LIKE ? OR author_name LIKE ?
    )`;

    const term = `%${search}%`;
    values.push(term, term, term, term, term);
  }

  if (subject) {
    sql += ` AND subject = ?`;
    values.push(subject);
  }

  if (topic) {
    sql += ` AND topic = ?`;
    values.push(topic);
  }

  sql += ` ORDER BY created_at DESC LIMIT 100`;

  const result = await env.DB.prepare(sql)
    .bind(...values)
    .all();

  return result.results || [];
}

async function createBook(env, user, data) {
  const title = cleanText(data.title, 200);
  const subject = cleanText(data.subject, 120);
  const topic = cleanText(data.topic, 120);
  const learningLevel = cleanText(data.learning_level, 80);
  const description = cleanText(data.description, 2000);
  const coverImage = validHttpUrl(data.cover_image_url);
  const authorName = cleanText(
    data.author_name || user.name || user.email,
    120
  );

  if (!title || !subject || !topic || !learningLevel) {
    throw new Error(
      "Book title, subject, topic and learning level are required."
    );
  }

  if (
    !Array.isArray(data.chapters) ||
    data.chapters.length < 1 ||
    data.chapters.length > 200
  ) {
    throw new Error("Add between 1 and 200 chapters.");
  }

  const chapters = data.chapters.map((chapter, index) => {
    if (!chapter || typeof chapter !== "object") {
      throw new Error("Invalid chapter data.");
    }

    const chapterTitle = cleanText(chapter.chapter_title, 200);
    const chapterContent = cleanText(chapter.chapter_content, 50000);

    if (!chapterTitle || !chapterContent) {
      throw new Error(
        `Chapter ${index + 1} needs a title and content.`
      );
    }

    return {
      number: index + 1,
      title: chapterTitle,
      content: chapterContent
    };
  });

  const id = makeBookId();
  const now = new Date().toISOString();

  const statements = [
    env.DB.prepare(
      `INSERT INTO books (
        id, owner_uid, owner_email, title, subject, topic,
        learning_level, description, cover_image_url,
        author_name, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).bind(
      id,
      user.uid,
      user.email,
      title,
      subject,
      topic,
      learningLevel,
      description,
      coverImage,
      authorName,
      now,
      now
    )
  ];

  for (const chapter of chapters) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO book_chapters (
          id, book_id, chapter_number,
          chapter_title, chapter_content
        ) VALUES (?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        id,
        chapter.number,
        chapter.title,
        chapter.content
      )
    );
  }

  await env.DB.batch(statements);

  return {
    id,
    status: "pending",
    message: "Book submitted. It will be visible after Admin approval."
  };
}

async function deleteBook(env, user, id, admin = false) {
  const book = await env.DB.prepare(
    `SELECT id, owner_uid FROM books WHERE id = ?`
  ).bind(id).first();

  if (!book) {
    return json({ error: "Book not found." }, 404);
  }

  if (!admin && book.owner_uid !== user.uid) {
    return json({
      error: "You can delete only your own book."
    }, 403);
  }

  await env.DB.prepare(
    `DELETE FROM books WHERE id = ?`
  ).bind(id).run();

  return json({
    success: true,
    message: "Book deleted successfully."
  });
}

async function toggleLike(env, user, id) {
  const book = await getBook(env, id);

  if (!book) {
    return json({ error: "Published book not found." }, 404);
  }

  const existing = await env.DB.prepare(
    `SELECT book_id FROM book_likes
     WHERE book_id = ? AND user_uid = ?`
  ).bind(id, user.uid).first();

  if (existing) {
    await env.DB.prepare(
      `DELETE FROM book_likes
       WHERE book_id = ? AND user_uid = ?`
    ).bind(id, user.uid).run();

    return json({ success: true, liked: false });
  }

  await env.DB.prepare(
    `INSERT OR IGNORE INTO book_likes
     (book_id, user_uid, created_at)
     VALUES (?, ?, ?)`
  ).bind(id, user.uid, new Date().toISOString()).run();

  return json({ success: true, liked: true });
}

async function addComment(env, user, id, data) {
  const book = await getBook(env, id);

  if (!book) {
    return json({ error: "Published book not found." }, 404);
  }

  const comment = cleanText(data.comment, 3000);

  if (!comment) {
    return json({ error: "Comment cannot be empty." }, 400);
  }

  const commentId = makeCommentId();

  await env.DB.prepare(
    `INSERT INTO book_comments (
      id, book_id, user_uid, user_name,
      comment, status, created_at
    ) VALUES (?, ?, ?, ?, ?, 'visible', ?)`
  ).bind(
    commentId,
    id,
    user.uid,
    user.name || user.email || "Reader",
    comment,
    new Date().toISOString()
  ).run();

  return json({
    success: true,
    comment_id: commentId
  }, 201);
}

async function adminAction(env, user, id, action) {
  await requireAdmin(env, user);

  if (!["approve", "reject"].includes(action)) {
    return json({ error: "Invalid admin action." }, 400);
  }

  const status = action === "approve" ? "published" : "rejected";

  const result = await env.DB.prepare(
    `UPDATE books
     SET status = ?, updated_at = ?
     WHERE id = ?`
  ).bind(status, new Date().toISOString(), id).run();

  if (!result.meta?.changes) {
    return json({ error: "Book not found." }, 404);
  }

  return json({
    success: true,
    id,
    status,
    message: `Book ${status} successfully.`
  });
}

async function handleRequest(request, env) {
  if (!env.DB) {
    return json({ error: "Book Tree database binding DB is missing." }, 500);
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  if (method === "GET" && path === "/api/health") {
    return json({
      success: true,
      service: "ALON HISTORYVERSE 24 Book Tree API",
      version: "1.0.0",
      status: "ONLINE"
    });
  }

  if (method === "GET" && path === "/api/books") {
    const books = await listBooks(env, url);

    return json({
      success: true,
      books
    });
  }

  if (method === "GET" && path === "/api/admin/books") {
    const user = await authenticate(request);
    await requireAdmin(env, user);

    const books = await listBooks(env, url, true);

    return json({
      success: true,
      books
    });
  }

  const adminMatch = path.match(
    /^\/api\/admin\/books\/([^/]+)\/(approve|reject)$/
  );

  if (method === "POST" && adminMatch) {
    const user = await authenticate(request);

    return adminAction(
      env,
      user,
      decodeURIComponent(adminMatch[1]),
      adminMatch[2]
    );
  }

  const bookMatch = path.match(/^\/api\/books\/([^/]+)$/);

  if (method === "GET" && bookMatch) {
    const id = decodeURIComponent(bookMatch[1]);
    const book = await getBook(env, id);

    if (!book) {
      return json({ error: "Published book not found." }, 404);
    }

    return json({
      success: true,
      book: await bookDetails(env, book)
    });
  }

  const commentsMatch = path.match(
    /^\/api\/books\/([^/]+)\/comments$/
  );

  if (method === "GET" && commentsMatch) {
    const id = decodeURIComponent(commentsMatch[1]);
    const book = await getBook(env, id);

    if (!book) {
      return json({ error: "Published book not found." }, 404);
    }

    const result = await env.DB.prepare(
      `SELECT id, user_name, comment, created_at
       FROM book_comments
       WHERE book_id = ? AND status = 'visible'
       ORDER BY created_at DESC
       LIMIT 100`
    ).bind(id).all();

    return json({
      success: true,
      comments: result.results || []
    });
  }

  const likeMatch = path.match(
    /^\/api\/books\/([^/]+)\/like$/
  );

  if (method === "POST" && likeMatch) {
    const user = await authenticate(request);

    return toggleLike(
      env,
      user,
      decodeURIComponent(likeMatch[1])
    );
  }

  if (method === "POST" && commentsMatch) {
    const user = await authenticate(request);
    const data = await readJson(request);

    return addComment(
      env,
      user,
      decodeURIComponent(commentsMatch[1]),
      data
    );
  }

  if (method === "POST" && path === "/api/books") {
    const user = await authenticate(request);
    const data = await readJson(request);
    const result = await createBook(env, user, data);

    return json({
      success: true,
      ...result
    }, 201);
  }

  if (method === "DELETE" && bookMatch) {
    const user = await authenticate(request);

    return deleteBook(
      env,
      user,
      decodeURIComponent(bookMatch[1])
    );
  }

  if (method === "DELETE" && path.startsWith("/api/admin/books/")) {
    const user = await authenticate(request);
    await requireAdmin(env, user);

    const id = decodeURIComponent(
      path.slice("/api/admin/books/".length)
    );

    return deleteBook(env, user, id, true);
  }

  return json({
    error: "API route not found."
  }, 404);
}

export default {
  async fetch(request, env) {
    const corsHeaders = getCorsHeaders(request);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    const origin = request.headers.get("Origin");

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return json({ error: "Origin not allowed." }, 403);
    }

    try {
      const response = await handleRequest(request, env);

      const headers = new Headers(response.headers);

      for (const [key, value] of Object.entries(corsHeaders)) {
        headers.set(key, value);
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
      });
    } catch (error) {
      const message = error?.message || "Internal server error.";

      const status =
        message.includes("Login required") ||
        message.includes("Authentication")
          ? 401
          : message.includes("Admin permission")
            ? 403
            : message.includes("required") ||
              message.includes("chapter") ||
              message.includes("too large") ||
              message.includes("Invalid")
                ? 400
                : 500;

      return json({
        success: false,
        error: status === 500
          ? "Server error. Please try again later."
          : message
      }, status, corsHeaders);
    }
  }
};
