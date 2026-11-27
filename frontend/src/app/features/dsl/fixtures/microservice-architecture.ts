/**
 * Representative multi-service DSL document used by parser tests.
 * It mirrors the requested six service databases without hardcoding them in the parser.
 */
export const MICROSERVICE_DSL = `# Microservice architecture sample — six isolated service databases
service USER-SERVICE DB [icon: person, color: #60a5fa] {
  users [icon: people, color: #60a5fa] {
    id BIGINT pk identity
    email VARCHAR(255) unique not null // login email
    password_hash TEXT not null
    created_at TIMESTAMPTZ default now()
  }
}

service AI-SERVICE DB [icon: smart_toy, color: #a78bfa] {
  conversations [icon: chat, color: #a78bfa] {
    id UUID pk
    user_id BIGINT fk
    title VARCHAR(255)
    created_at TIMESTAMPTZ default now()
  }
  messages [icon: chat_bubble, color: #a78bfa] {
    id UUID pk
    conversation_id UUID fk
    role VARCHAR(32)
    body TEXT
  }
  ai_jobs [icon: memory, color: #a78bfa] {
    id UUID pk
    conversation_id UUID fk
    status VARCHAR(32) default pending
  }
}

service BLOG-SERVICE DB [icon: article, color: #34d399] {
  posts [icon: article, color: #34d399] {
    id UUID pk
    posted_by UUID fk // questionable link to USER-SERVICE.users.id
    title VARCHAR(255) not null
    body TEXT
  }
  comments [icon: comment, color: #34d399] {
    id UUID pk
    post_id UUID fk
    author_id UUID fk
    body TEXT
  }
}

service BOOK-SERVICE DB [icon: menu_book, color: #fbbf24] {
  books [icon: menu_book, color: #fbbf24] {
    id UUID pk
    title VARCHAR(255) not null
  }
  loans [icon: event, color: #fbbf24] {
    id UUID pk
    book_id UUID fk
    user_id BIGINT fk
  }
}

service EXAM-SERVICE DB [icon: quiz, color: #f472b6] {
  exams [icon: quiz, color: #f472b6] {
    id UUID pk
    user_id BIGINT fk
    score NUMERIC(5,2)
  }
  questions [icon: help, color: #f472b6] {
    id UUID pk
    exam_id UUID fk
    prompt TEXT
  }
}

service MEDIA-STREAMING-SERVICE DB [icon: play_circle, color: #22d3ee] {
  videos [icon: movie, color: #22d3ee] {
    id UUID pk
    owner_id UUID fk
    title VARCHAR(255)
  }
  streams [icon: live_tv, color: #22d3ee] {
    id UUID pk
    video_id UUID fk
    viewer_id BIGINT fk
  }
}

# Database relationships (real FK constraints)
USER-SERVICE.users.id < AI-SERVICE.conversations.user_id [onDelete: CASCADE]
AI-SERVICE.conversations.id < AI-SERVICE.messages.conversation_id [onDelete: CASCADE]
AI-SERVICE.conversations.id < AI-SERVICE.ai_jobs.conversation_id
USER-SERVICE.users.id < BLOG-SERVICE.posts.posted_by [comment: Preserve as declared]
BLOG-SERVICE.posts.id < BLOG-SERVICE.comments.post_id [onDelete: CASCADE]
BLOG-SERVICE.posts.id < BOOK-SERVICE.books.id [comment: questionable catalog link]
BOOK-SERVICE.books.id < BOOK-SERVICE.loans.book_id [onDelete: RESTRICT]
USER-SERVICE.users.id < BOOK-SERVICE.loans.user_id
USER-SERVICE.users.id < EXAM-SERVICE.exams.user_id
EXAM-SERVICE.exams.id < EXAM-SERVICE.questions.exam_id
USER-SERVICE.users.id < MEDIA-STREAMING-SERVICE.streams.viewer_id
MEDIA-STREAMING-SERVICE.videos.id < MEDIA-STREAMING-SERVICE.streams.video_id

# Application-level joins — no FK constraint
USER-SERVICE.users.id - AI-SERVICE.ai_jobs.id [join: LEFT, name: user_ai_jobs]
AI-SERVICE.conversations.id - BLOG-SERVICE.posts.id [join: INNER, name: conversation_posts]
BLOG-SERVICE.posts.id - MEDIA-STREAMING-SERVICE.videos.id [join: LEFT, name: featured_media]
`;
