
/**
 * ============================================================
 * ALON HISTORYVERSE 24
 * BOOK TREE API WORKER
 * File: book-tree-api/worker.js
 * Creator: Baba Thecno Guru
 * Version: 1.1.3
 *
 * Independent Book Tree API
 * Database: alon-historyverse-24-book-tree-db
 * Binding: DB
 *
 * Firebase Project: historyverse-fc8bb
 *
 * Features:
 * - Verified Firebase Authentication
 * - Firebase Admin Custom Claim
 * - Public published book reading
 * - Authenticated book submission
 * - Owner book editing and deletion
 * - Admin approval / rejection
 * - Chapters
 * - Like / Dislike
 * - Comments
 * - Reader history
 * - Duplicate reader protection
 * - Protected public book details
 * - Correct authentication error responses
 * ============================================================
 */

const PROJECT_ID = "historyverse-fc8bb";
const API_VERSION = "1.1.3";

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

/* ============================================================
   HTTP ERROR HANDLING
============================================================ */

class HttpError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

function badRequest(message) {
  throw new HttpError(message, 400);
}

function unauthorized(message = "Login required.") {
  throw new HttpError(message, 401);
}

function forbidden(message = "Permission denied.") {
  throw new HttpError(message, 403);
}

function serviceUnavailable(
  message = "Authentication service is temporarily unavailable."
) {
  throw new HttpError(message, 503);
}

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
    "Access-Control-Allow-Methods":
      "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

/* ============================================================
   FIREBASE AUTHENTICATION
============================================================ */

function base64UrlDecode(value) {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = normalized.padEnd(
    Math.ceil(normalized.length / 4) * 4,
    "="
  );

  try {
    return Uint8Array.from(
      atob(padded),
      character => character.charCodeAt(0)
    );
  } catch {
    unauthorized("Invalid authentication token.");
  }
}

function decodeJwtPart(value) {
  try {
    return JSON.parse(
      new TextDecoder().decode(base64UrlDecode(value))
    );
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }

    unauthorized("Invalid authentication token.");
  }
}

async function verifyFirebaseToken(token) {
  if (
    typeof token !== "string" ||
    token.length > 12000
  ) {
    unauthorized("Invalid authentication token.");
  }

  const parts = token.split(".");

  if (parts.length !== 3) {
    unauthorized("Invalid authentication token.");
  }

  const header = decodeJwtPart(parts[0]);
  const payload = decodeJwtPart(parts[1]);

  if (
    !header ||
    !payload ||
    header.alg !== "RS256" ||
    !header.kid ||
    typeof payload.sub !== "string" ||
    !payload.sub
  ) {
    unauthorized("Invalid authentication token.");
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
    !Number.isFinite(payload.auth_time) ||
    payload.auth_time > now ||
    payload.sub.length > 128
  ) {
    unauthorized("Authentication token expired or invalid.");
  }

  let response;

  try {
    response = await fetch(FIREBASE_JWKS_URL, {
      cf: {
        cacheTtl: 300,
        cacheEverything: true
      }
    });
  } catch {
    serviceUnavailable(
      "Unable to reach Firebase authentication service."
    );
  }

  if (!response.ok) {
    serviceUnavailable(
      "Firebase authentication service is unavailable."
    );
  }

  let keySet;

  try {
    keySet = await response.json();
  } catch {
    serviceUnavailable(
      "Firebase signing keys could not be loaded."
    );
  }

  const jwk = keySet.keys?.find(
    key =>
      key.kid === header.kid &&
      key.kty === "RSA"
  );

  if (!jwk) {
    unauthorized("Authentication signing key not found.");
  }

  let publicKey;

  try {
    publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      {
        name: "RSASSA-PKCS1-v1_5",
        hash: "SHA-256"
      },
      false,
      ["verify"]
    );
  } catch {
    serviceUnavailable(
      "Firebase signing key could not be processed."
    );
  }

  let valid;

  try {
    valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      base64UrlDecode(parts[2]),
      new TextEncoder().encode(
        `${parts[0]}.${parts[1]}`
      )
    );
  } catch {
    unauthorized("Authentication signature invalid.");
  }

  if (!valid) {
    unauthorized("Authentication signature invalid.");
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === "string"
      ? payload.email.slice(0, 254).toLowerCase()
      : "",
    name: typeof payload.name === "string"
      ? payload.name.slice(0, 120)
      : "",
    isAdmin: payload.admin === true
  };
}

async function authenticate(request) {
  const authorization =
    request.headers.get("Authorization") || "";

  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    unauthorized("Login required.");
  }

  return verifyFirebaseToken(match[1]);
}

/* ============================================================
   INPUT HELPERS
============================================================ */

function cleanText(value, maxLength = 5000) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().slice(0, maxLength);
}

function validHttpUrl(value) {
  if (!value) {
    return "";
  }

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

function makeId(prefix) {
  return prefix + crypto.randomUUID()
    .replace(/-/g, "")
    .slice(0, 12)
    .toUpperCase();
}

function makeBookId() {
  return makeId("AH24-BOOK-");
}

function makeReaderId() {
  return makeId("READER-");
}

function makeChapterId() {
  return makeId("AH24-CHAPTER-");
}

function makeCommentId() {
  return makeId("AH24-COMMENT-");
}

function makeApprovalId() {
  return makeId("AH24-APPROVAL-");
}

async function readJson(request) {
  const text = await request.text();

  if (
    new TextEncoder().encode(text).byteLength > 1_000_000
  ) {
    badRequest("Request is too large.");
  }

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    badRequest("Invalid JSON data.");
  }

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    badRequest("Invalid request data.");
  }

  return data;
}

function getBookCode(data) {
  const supplied = cleanText(
    data.book_code || data.code,
    80
  );

  if (supplied) {
    if (!/^AH24-BOOK-[A-Z0-9-]{4,60}$/i.test(supplied)) {
      badRequest("Invalid book code.");
    }

    return supplied.toUpperCase();
  }

  return makeBookId();
}

/* ============================================================
   USER MANAGEMENT
============================================================ */

async function ensureUser(env, user) {
  const existing = await env.DB.prepare(
    `SELECT id, status
     FROM users
     WHERE id = ?
     LIMIT 1`
  ).bind(user.uid).first();

  const username = cleanText(
    user.name || user.email || "Reader",
    120
  );

  if (existing) {
    if (existing.status !== "active") {
      forbidden("User account is not active.");
    }

    const emailOwner = user.email
      ? await env.DB.prepare(
          `SELECT id FROM users
           WHERE email = ? AND id != ?
           LIMIT 1`
        ).bind(user.email, user.uid).first()
      : null;

    await env.DB.prepare(
      `UPDATE users
       SET username = ?,
           email = ?
       WHERE id = ?`
    ).bind(
      username,
      emailOwner ? null : (user.email || null),
      user.uid
    ).run();

    return;
  }

  const emailOwner = user.email
    ? await env.DB.prepare(
        `SELECT id FROM users
         WHERE email = ?
         LIMIT 1`
      ).bind(user.email).first()
    : null;

  await env.DB.prepare(
    `INSERT INTO users (
      id,
      reader_id,
      username,
      email,
      role,
      status
    ) VALUES (?, ?, ?, ?, 'reader', 'active')`
  ).bind(
    user.uid,
    makeReaderId(),
    username,
    emailOwner ? null : (user.email || null)
  ).run();
}

async function requireAdmin(env, user) {
  if (user.isAdmin !== true) {
    forbidden("Admin permission required.");
  }

  await ensureUser(env, user);

  return true;
}

/* ============================================================
   BOOK CODE AND CHAPTERS
============================================================ */

function normalizeChapter(chapter, index) {
  if (
    !chapter ||
    typeof chapter !== "object" ||
    Array.isArray(chapter)
  ) {
    badRequest("Invalid chapter data.");
  }

  const title = cleanText(
    chapter.chapter_title || chapter.title,
    200
  );

  const content = cleanText(
    chapter.content || chapter.chapter_content,
    50000
  );

  if (!title || !content) {
    badRequest(
      `Chapter ${index + 1} needs a title and content.`
    );
  }

  return {
    number: index + 1,
    title,
    content
  };
}

function normalizeChapters(data) {
  if (
    !Array.isArray(data.chapters) ||
    data.chapters.length < 1 ||
    data.chapters.length > 200
  ) {
    badRequest("Add between 1 and 200 chapters.");
  }

  return data.chapters.map(normalizeChapter);
}

async function getChapters(env, bookId) {
  const result = await env.DB.prepare(
    `SELECT
       id,
       chapter_number,
       chapter_title,
       content
     FROM chapters
     WHERE book_id = ?
     ORDER BY chapter_number ASC`
  ).bind(bookId).all();

  return (result.results || []).map(chapter => ({
    ...chapter,
    chapter_content: chapter.content
  }));
}

async function getBook(env, id, includePrivate = false) {
  const query = includePrivate
    ? `SELECT * FROM books WHERE id = ?`
    : `SELECT * FROM books
       WHERE id = ? AND status = 'published'`;

  return env.DB.prepare(query)
    .bind(id)
    .first();
}

/* ============================================================
   PUBLIC BOOK DATA
   Only approved public fields are returned.
   Internal user IDs are never exposed here.
============================================================ */

function publicBookFields(book) {
  return {
    id: book.id,
    book_code: book.book_code,
    code: book.book_code,
    title: book.title,
    author: book.author,
    author_name: book.author,
    subject: book.subject,
    topic: book.topic,
    learning_level: book.learning_level,
    short_description: book.short_description,
    description: book.short_description,
    cover_image: book.cover_image,
    cover_image_url: book.cover_image,
    status: book.status,
    created_at: book.created_at,
    updated_at: book.updated_at
  };
}

async function bookDetails(env, book) {
  const chapters = await getChapters(env, book.id);

  const counts = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN reaction = 'like' THEN 1 ELSE 0 END) AS likes,
       SUM(CASE WHEN reaction = 'dislike' THEN 1 ELSE 0 END) AS dislikes
     FROM book_reactions
     WHERE book_id = ?`
  ).bind(book.id).first();

  const readers = await env.DB.prepare(
    `SELECT COUNT(*) AS total
     FROM book_readers
     WHERE book_id = ?`
  ).bind(book.id).first();

  return {
    ...publicBookFields(book),
    chapters,
    likes: Number(counts?.likes || 0),
    dislikes: Number(counts?.dislikes || 0),
    readers: Number(readers?.total || 0)
  };
}

/* ============================================================
   BOOK LIST
============================================================ */

async function listBooks(
  env,
  url,
  mode = "public",
  user = null
) {
  const search = cleanText(url.searchParams.get("q"), 120);
  const subject = cleanText(url.searchParams.get("subject"), 120);
  const topic = cleanText(url.searchParams.get("topic"), 120);

  const requested = url.searchParams.get("status");

  let status = "published";

  if (mode === "admin") {
    status = ["pending", "published", "rejected"].includes(requested)
      ? requested
      : "pending";
  }

  if (mode === "mine") {
    status = ["pending", "published", "rejected"].includes(requested)
      ? requested
      : "all";
  }

  const columns = mode === "public"
    ? `id, book_code, title, author, subject, topic,
       learning_level, short_description, cover_image,
       status, created_at, updated_at`
    : `*`;

  let sql = `SELECT ${columns} FROM books WHERE 1 = 1`;
  const values = [];

  if (status !== "all") {
    sql += ` AND status = ?`;
    values.push(status);
  }

  if (mode === "mine") {
    sql += ` AND created_by = ?`;
    values.push(user.uid);
  }

  if (search) {
    sql += ` AND (
      title LIKE ?
      OR subject LIKE ?
      OR topic LIKE ?
      OR short_description LIKE ?
      OR author LIKE ?
      OR book_code LIKE ?
    )`;

    const term = `%${search}%`;

    values.push(
      term, term, term, term, term, term
    );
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

/* ============================================================
   CREATE BOOK
============================================================ */

async function createBook(env, user, data) {
  await ensureUser(env, user);

  const title = cleanText(data.title, 200);
  const subject = cleanText(data.subject, 120);
  const topic = cleanText(data.topic, 120);

  const learningLevel = cleanText(
    data.learning_level || data.level,
    80
  );

  const description = cleanText(
    data.short_description || data.description,
    2000
  );

  const imageInput =
    data.cover_image || data.cover_image_url || "";

  if (
    typeof imageInput === "string" &&
    imageInput.startsWith("data:")
  ) {
    badRequest(
      "Base64 image upload is not available yet. Use an HTTPS image URL."
    );
  }

  const coverImage = validHttpUrl(imageInput);

  if (imageInput && !coverImage) {
    badRequest(
      "Cover image must be a valid HTTP or HTTPS URL."
    );
  }

  if (data.video || data.video_url) {
    badRequest(
      "Video storage is not available yet. Video support requires the separate media storage setup."
    );
  }

  const author = cleanText(
    data.author || data.author_name ||
    user.name || user.email || "Unknown",
    120
  );

  if (!title || !subject || !topic || !learningLevel) {
    badRequest(
      "Book title, subject, topic and learning level are required."
    );
  }

  const chapters = normalizeChapters(data);
  const id = makeBookId();
  const bookCode = getBookCode(data);
  const now = new Date().toISOString();

  const statements = [
    env.DB.prepare(
      `INSERT INTO books (
        id,
        book_code,
        title,
        author,
        subject,
        topic,
        learning_level,
        short_description,
        cover_image,
        status,
        created_by,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
    ).bind(
      id,
      bookCode,
      title,
      author,
      subject,
      topic,
      learningLevel,
      description,
      coverImage,
      user.uid,
      now,
      now
    )
  ];

  for (const chapter of chapters) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO chapters (
          id,
          book_id,
          chapter_number,
          chapter_title,
          content
        ) VALUES (?, ?, ?, ?, ?)`
      ).bind(
        makeChapterId(),
        id,
        chapter.number,
        chapter.title,
        chapter.content
      )
    );
  }

  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (String(error?.message || "").includes("UNIQUE")) {
      badRequest(
        "This book code already exists. Please use a different code."
      );
    }

    throw error;
  }

  return {
    id,
    book_code: bookCode,
    code: bookCode,
    status: "pending",
    message:
      "Book submitted. It will be visible after Admin approval."
  };
}

/* ============================================================
   UPDATE BOOK
============================================================ */

async function updateBook(env, user, id, data, admin = false) {
  await ensureUser(env, user);

  const book = await getBook(env, id, true);

  if (!book) {
    return json({ error: "Book not found." }, 404);
  }

  if (!admin && book.created_by !== user.uid) {
    return json({
      error: "You can edit only your own book."
    }, 403);
  }

  const title = cleanText(
    data.title !== undefined ? data.title : book.title,
    200
  );

  const author = cleanText(
    data.author || data.author_name || book.author,
    120
  );

  const subject = cleanText(
    data.subject !== undefined ? data.subject : book.subject,
    120
  );

  const topic = cleanText(
    data.topic !== undefined ? data.topic : book.topic,
    120
  );

  const learningLevel = cleanText(
    data.learning_level || data.level || book.learning_level,
    80
  );

  const description = cleanText(
    data.short_description !== undefined
      ? data.short_description
      : data.description !== undefined
        ? data.description
        : book.short_description,
    2000
  );

  const imageInput =
    data.cover_image !== undefined
      ? data.cover_image
      : data.cover_image_url !== undefined
        ? data.cover_image_url
        : book.cover_image;

  if (
    typeof imageInput === "string" &&
    imageInput.startsWith("data:")
  ) {
    badRequest(
      "Base64 image upload is not available yet. Use an HTTPS image URL."
    );
  }

  const coverImage = imageInput
    ? validHttpUrl(imageInput)
    : "";

  if (imageInput && !coverImage) {
    badRequest(
      "Cover image must be a valid HTTP or HTTPS URL."
    );
  }

  if (data.video || data.video_url) {
    badRequest("Video storage is not available yet.");
  }

  if (!title || !author || !subject || !topic || !learningLevel) {
    badRequest("Required book details are missing.");
  }

  const chapters = data.chapters !== undefined
    ? normalizeChapters(data)
    : null;

  const now = new Date().toISOString();
  const statements = [];

  if (admin) {
    statements.push(
      env.DB.prepare(
        `UPDATE books
         SET title = ?,
             author = ?,
             subject = ?,
             topic = ?,
             learning_level = ?,
             short_description = ?,
             cover_image = ?,
             updated_at = ?
         WHERE id = ?`
      ).bind(
        title,
        author,
        subject,
        topic,
        learningLevel,
        description,
        coverImage,
        now,
        id
      )
    );
  } else {
    statements.push(
      env.DB.prepare(
        `UPDATE books
         SET title = ?,
             author = ?,
             subject = ?,
             topic = ?,
             learning_level = ?,
             short_description = ?,
             cover_image = ?,
             status = 'pending',
             approved_by = NULL,
             approved_at = NULL,
             updated_at = ?
         WHERE id = ?`
      ).bind(
        title,
        author,
        subject,
        topic,
        learningLevel,
        description,
        coverImage,
        now,
        id
      )
    );
  }

  if (chapters) {
    statements.push(
      env.DB.prepare(
        `DELETE FROM chapters WHERE book_id = ?`
      ).bind(id)
    );

    for (const chapter of chapters) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO chapters (
            id,
            book_id,
            chapter_number,
            chapter_title,
            content
          ) VALUES (?, ?, ?, ?, ?)`
        ).bind(
          makeChapterId(),
          id,
          chapter.number,
          chapter.title,
          chapter.content
        )
      );
    }
  }

  await env.DB.batch(statements);

  return json({
    success: true,
    id,
    status: admin ? book.status : "pending",
    message: admin
      ? "Book updated successfully."
      : "Book updated and sent for Admin review."
  });
}

/* ============================================================
   DELETE BOOK
============================================================ */

async function deleteBook(env, user, id, admin = false) {
  const book = await env.DB.prepare(
    `SELECT id, created_by
     FROM books
     WHERE id = ?`
  ).bind(id).first();

  if (!book) {
    return json({ error: "Book not found." }, 404);
  }

  if (!admin && book.created_by !== user.uid) {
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

/* ============================================================
   READER HISTORY
   Requires the unique index:
   idx_book_readers_book_user
============================================================ */

async function recordReader(env, user, bookId) {
  await ensureUser(env, user);

  /*
   * The database unique index prevents duplicate records,
   * including simultaneous requests from the same user.
   * Existing read history is updated, not duplicated.
   */

  await env.DB.prepare(
    `INSERT INTO book_readers (
      id,
      book_id,
      user_id,
      read_at
    ) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(book_id, user_id)
    DO UPDATE SET read_at = CURRENT_TIMESTAMP`
  ).bind(
    crypto.randomUUID(),
    bookId,
    user.uid
  ).run();
}

async function getReadingHistory(env, user) {
  await ensureUser(env, user);

  const result = await env.DB.prepare(
    `SELECT
       br.read_at,
       b.id,
       b.book_code,
       b.title,
       b.author,
       b.subject,
       b.topic,
       b.learning_level,
       b.short_description,
       b.cover_image,
       b.status,
       b.created_at,
       b.updated_at
     FROM book_readers br
     INNER JOIN books b
       ON b.id = br.book_id
     WHERE br.user_id = ?
       AND b.status = 'published'
     ORDER BY br.read_at DESC
     LIMIT 200`
  ).bind(user.uid).all();

  const history = (result.results || []).map(book => ({
    ...publicBookFields(book),
    read_at: book.read_at
  }));

  return json({
    success: true,
    history,
    reading_history: history,
    total: history.length
  });
}

/* ============================================================
   LIKE / DISLIKE
============================================================ */

async function setReaction(env, user, id, data) {
  await ensureUser(env, user);

  const book = await getBook(env, id);

  if (!book) {
    return json({
      error: "Published book not found."
    }, 404);
  }

  const reaction = data.reaction;

  if (
    reaction !== null &&
    reaction !== "like" &&
    reaction !== "dislike"
  ) {
    return json({
      error: "Reaction must be like, dislike or null."
    }, 400);
  }

  if (reaction === null) {
    await env.DB.prepare(
      `DELETE FROM book_reactions
       WHERE book_id = ? AND user_id = ?`
    ).bind(id, user.uid).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO book_reactions (
        id,
        book_id,
        user_id,
        reaction
      ) VALUES (?, ?, ?, ?)
      ON CONFLICT(book_id, user_id)
      DO UPDATE SET reaction = excluded.reaction`
    ).bind(
      crypto.randomUUID(),
      id,
      user.uid,
      reaction
    ).run();
  }

  const counts = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN reaction = 'like' THEN 1 ELSE 0 END) AS likes,
       SUM(CASE WHEN reaction = 'dislike' THEN 1 ELSE 0 END) AS dislikes
     FROM book_reactions
     WHERE book_id = ?`
  ).bind(id).first();

  return json({
    success: true,
    reaction,
    likes: Number(counts?.likes || 0),
    dislikes: Number(counts?.dislikes || 0)
  });
}

/* ============================================================
   COMMENTS
============================================================ */

async function addComment(env, user, id, data) {
  await ensureUser(env, user);

  const book = await getBook(env, id);

  if (!book) {
    return json({
      error: "Published book not found."
    }, 404);
  }

  const comment = cleanText(data.comment, 3000);

  if (!comment) {
    return json({
      error: "Comment cannot be empty."
    }, 400);
  }

  const commentId = makeCommentId();

  await env.DB.prepare(
    `INSERT INTO book_comments (
      id,
      book_id,
      user_id,
      comment,
      status
    ) VALUES (?, ?, ?, ?, 'active')`
  ).bind(
    commentId,
    id,
    user.uid,
    comment
  ).run();

  return json({
    success: true,
    comment_id: commentId
  }, 201);
}

async function listComments(env, id) {
  const book = await getBook(env, id);

  if (!book) {
    return json({
      error: "Published book not found."
    }, 404);
  }

  const result = await env.DB.prepare(
    `SELECT
       c.id,
       c.book_id,
       c.user_id,
       u.username,
       c.comment,
       c.created_at
     FROM book_comments c
     LEFT JOIN users u ON u.id = c.user_id
     WHERE c.book_id = ?
       AND c.status = 'active'
     ORDER BY c.created_at DESC
     LIMIT 100`
  ).bind(id).all();

  return json({
    success: true,
    comments: result.results || []
  });
}

/* ============================================================
   ADMIN APPROVAL
============================================================ */

async function adminAction(env, user, id, action, data = {}) {
  await requireAdmin(env, user);

  if (
    action !== "approve" &&
    action !== "reject"
  ) {
    return json({
      error: "Invalid admin action."
    }, 400);
  }

  const book = await env.DB.prepare(
    `SELECT id FROM books WHERE id = ?`
  ).bind(id).first();

  if (!book) {
    return json({
      error: "Book not found."
    }, 404);
  }

  const status = action === "approve"
    ? "published"
    : "rejected";

  const now = new Date().toISOString();
  const notes = cleanText(data.notes, 1000);

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE books
       SET status = ?,
           approved_by = ?,
           approved_at = ?,
           updated_at = ?
       WHERE id = ?`
    ).bind(
      status,
      user.uid,
      action === "approve" ? now : null,
      now,
      id
    ),

    env.DB.prepare(
      `INSERT INTO book_approval_logs (
        id,
        book_id,
        admin_id,
        action,
        notes
      ) VALUES (?, ?, ?, ?, ?)`
    ).bind(
      makeApprovalId(),
      id,
      user.uid,
      action,
      notes || null
    )
  ]);

  return json({
    success: true,
    id,
    status,
    message: `Book ${status} successfully.`
  });
}

/* ============================================================
   ROUTE HANDLER
============================================================ */

async function handleRequest(request, env) {
  if (!env.DB) {
    throw new HttpError(
      "Book Tree database binding DB is missing.",
      500
    );
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  /* HEALTH */

  if (
    method === "GET" &&
    (path === "/" || path === "/api/health")
  ) {
    await env.DB.prepare(
      "SELECT 1 AS database_ok"
    ).first();

    return json({
      success: true,
      service: "ALON HISTORYVERSE 24 Book Tree API",
      version: API_VERSION,
      status: "ONLINE",
      database: "CONNECTED"
    });
  }

  /* PUBLIC BOOK LIST */

  if (
    method === "GET" &&
    path === "/api/books"
  ) {
    const books = await listBooks(env, url, "public");

    return json({
      success: true,
      books
    });
  }

  /* MY READING HISTORY */

  if (
    method === "GET" &&
    path === "/api/my/reading-history"
  ) {
    const user = await authenticate(request);

    return getReadingHistory(env, user);
  }

  /* ============================================================
     MY BOOK DETAILS — OWNER ONLY
     Loads private book details and all chapters.
     Only the authenticated owner can access this route.
  ============================================================ */

  const myBookMatch = path.match(
    /^\/api\/my\/books\/([^/]+)$/
  );

  if (
    method === "GET" &&
    myBookMatch
  ) {
    const user = await authenticate(request);

    await ensureUser(env, user);

    const id = decodeURIComponent(myBookMatch[1]);

    const book = await getBook(env, id, true);

    if (!book || book.created_by !== user.uid) {
      return json({
        success: false,
        error: "Book not found."
      }, 404);
    }

    const details = await bookDetails(env, book);

    return json({
      success: true,
      book: details
    });
  }

  /* MY BOOKS */

  if (
    method === "GET" &&
    path === "/api/my/books"
  ) {
    const user = await authenticate(request);
    await ensureUser(env, user);

    const books = await listBooks(
      env,
      url,
      "mine",
      user
    );

    return json({
      success: true,
      books
    });
  }

  /* ADMIN BOOK LIST */

  if (
    method === "GET" &&
    path === "/api/admin/books"
  ) {
    const user = await authenticate(request);
    await requireAdmin(env, user);

    const books = await listBooks(
      env,
      url,
      "admin"
    );

    return json({
      success: true,
      books
    });
  }

  /* ADMIN APPROVE / REJECT */

  const adminActionMatch = path.match(
    /^\/api\/admin\/books\/([^/]+)\/(approve|reject)$/
  );

  if (
    method === "POST" &&
    adminActionMatch
  ) {
    const user = await authenticate(request);
    const data = await readJson(request);

    return adminAction(
      env,
      user,
      decodeURIComponent(adminActionMatch[1]),
      adminActionMatch[2],
      data
    );
  }

  /* ADMIN BOOK ROUTE */

  const adminBookMatch = path.match(
    /^\/api\/admin\/books\/([^/]+)$/
  );

  if (
    method === "DELETE" &&
    adminBookMatch
  ) {
    const user = await authenticate(request);
    await requireAdmin(env, user);

    return deleteBook(
      env,
      user,
      decodeURIComponent(adminBookMatch[1]),
      true
    );
  }

  if (
    (method === "PUT" || method === "PATCH") &&
    adminBookMatch
  ) {
    const user = await authenticate(request);
    await requireAdmin(env, user);

    const data = await readJson(request);

    return updateBook(
      env,
      user,
      decodeURIComponent(adminBookMatch[1]),
      data,
      true
    );
  }

  /* CREATE BOOK */

  if (
    method === "POST" &&
    path === "/api/books"
  ) {
    const user = await authenticate(request);
    const data = await readJson(request);

    const result = await createBook(
      env,
      user,
      data
    );

    return json({
      success: true,
      ...result
    }, 201);
  }

  /* BOOK DETAILS */

  const bookMatch = path.match(
    /^\/api\/books\/([^/]+)$/
  );

  if (
    method === "GET" &&
    bookMatch
  ) {
    const id = decodeURIComponent(bookMatch[1]);

    const book = await getBook(env, id);

    if (!book) {
      return json({
        error: "Published book not found."
      }, 404);
    }

    const authorization =
      request.headers.get("Authorization") || "";

    if (authorization) {
      const user = await authenticate(request);
      await recordReader(env, user, id);
    }

    const details = await bookDetails(env, book);

    return json({
      success: true,
      book: details
    });
  }

  /* COMMENTS */

  const commentsMatch = path.match(
    /^\/api\/books\/([^/]+)\/comments$/
  );

  if (
    method === "GET" &&
    commentsMatch
  ) {
    return listComments(
      env,
      decodeURIComponent(commentsMatch[1])
    );
  }

  if (
    method === "POST" &&
    commentsMatch
  ) {
    const user = await authenticate(request);
    const data = await readJson(request);

    return addComment(
      env,
      user,
      decodeURIComponent(commentsMatch[1]),
      data
    );
  }

  /* REACTIONS */

  const reactionMatch = path.match(
    /^\/api\/books\/([^/]+)\/(reaction|like)$/
  );

  if (
    method === "POST" &&
    reactionMatch
  ) {
    const user = await authenticate(request);
    const id = decodeURIComponent(reactionMatch[1]);

    const data = reactionMatch[2] === "like"
      ? { reaction: "like" }
      : await readJson(request);

    return setReaction(
      env,
      user,
      id,
      data
    );
  }

  /* EDIT OWN BOOK */

  if (
    (method === "PUT" || method === "PATCH") &&
    bookMatch
  ) {
    const user = await authenticate(request);
    const data = await readJson(request);

    return updateBook(
      env,
      user,
      decodeURIComponent(bookMatch[1]),
      data,
      false
    );
  }

  /* DELETE OWN BOOK */

  if (
    method === "DELETE" &&
    bookMatch
  ) {
    const user = await authenticate(request);

    return deleteBook(
      env,
      user,
      decodeURIComponent(bookMatch[1])
    );
  }

  return json({
    success: false,
    error: "API route not found."
  }, 404);
}

/* ============================================================
   MAIN WORKER
============================================================ */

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

    if (
      origin &&
      !ALLOWED_ORIGINS.has(origin)
    ) {
      return json({
        error: "Origin not allowed."
      }, 403);
    }

    try {
      const response = await handleRequest(
        request,
        env
      );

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
      const message =
        error?.message || "Internal server error.";

      let status = error instanceof HttpError
        ? error.status
        : 500;

      /*
       * Fallback classification for validation errors
       * that originate from existing helper functions.
       */

      if (!(error instanceof HttpError)) {
        const lower = message.toLowerCase();

        if (
          lower.includes("login required") ||
          lower.includes("authentication token") ||
          lower.includes("authentication signature") ||
          lower.includes("signing key")
        ) {
          status = 401;
        } else if (
          lower.includes("admin permission") ||
          lower.includes("not active")
        ) {
          status = 403;
        } else if (
          lower.includes("required") ||
          lower.includes("chapter") ||
          lower.includes("too large") ||
          lower.includes("invalid") ||
          lower.includes("cannot be empty") ||
          lower.includes("must be") ||
          lower.includes("base64") ||
          lower.includes("video") ||
          lower.includes("already exists")
        ) {
          status = 400;
        }
      }

      return json({
        success: false,
        error: status >= 500
          ? "Server error. Please try again later."
          : message
      }, status, corsHeaders);
    }
  }
};

