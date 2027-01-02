CREATE TABLE exam (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL REFERENCES course(id),
  title varchar(120) NOT NULL CHECK (btrim(title) <> ''),
  opens_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  show_solutions boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  created_by bigint NOT NULL REFERENCES app_user(id),
  published_at timestamptz,
  results_published_at timestamptz,
  CHECK (opens_at < ends_at),
  CHECK (duration_minutes * interval '1 minute' <= ends_at - opens_at),
  CHECK (published_at IS NULL OR published_at < opens_at),
  CHECK (results_published_at IS NULL OR (published_at IS NOT NULL AND results_published_at >= ends_at))
);

CREATE TABLE exam_class (
  exam_id bigint NOT NULL REFERENCES exam(id),
  class_id bigint NOT NULL REFERENCES teaching_class(id),
  PRIMARY KEY (exam_id, class_id)
);

CREATE TABLE exam_question (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exam_id bigint NOT NULL REFERENCES exam(id),
  source_question_id bigint NOT NULL CHECK (source_question_id > 0),
  source_version_id bigint,
  position integer NOT NULL CHECK (position > 0),
  points numeric(5,2) NOT NULL CHECK (points > 0 AND points <= 100),
  snapshot jsonb,
  UNIQUE (exam_id, id),
  UNIQUE (exam_id, source_question_id),
  UNIQUE (exam_id, position),
  CHECK ((source_version_id IS NULL AND snapshot IS NULL)
    OR (source_version_id IS NOT NULL AND source_version_id > 0 AND snapshot IS NOT NULL
      AND jsonb_typeof(snapshot) = 'object'
      AND snapshot ?& ARRAY['type', 'stem', 'options', 'answerKey', 'gradingRule']))
);

CREATE TABLE exam_recipient (
  exam_id bigint NOT NULL REFERENCES exam(id),
  student_id bigint NOT NULL REFERENCES app_user(id),
  PRIMARY KEY (exam_id, student_id)
);

CREATE TABLE exam_attempt (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exam_id bigint NOT NULL REFERENCES exam(id),
  student_id bigint NOT NULL REFERENCES app_user(id),
  started_at timestamptz NOT NULL,
  deadline_at timestamptz NOT NULL,
  submitted_at timestamptz,
  submit_reason varchar(8) CHECK (submit_reason IN ('MANUAL', 'TIMEOUT')),
  total_score numeric(5,2) CHECK (total_score BETWEEN 0 AND 100),
  UNIQUE (exam_id, student_id),
  UNIQUE (exam_id, id),
  FOREIGN KEY (exam_id, student_id) REFERENCES exam_recipient(exam_id, student_id),
  CHECK (started_at < deadline_at),
  CHECK (
    (submitted_at IS NULL AND submit_reason IS NULL AND total_score IS NULL)
    OR (submitted_at IS NOT NULL AND submit_reason IS NOT NULL AND submitted_at >= started_at
      AND ((submit_reason = 'MANUAL' AND submitted_at < deadline_at)
        OR (submit_reason = 'TIMEOUT' AND submitted_at = deadline_at)))
  )
);

CREATE TABLE exam_answer (
  exam_id bigint NOT NULL REFERENCES exam(id),
  attempt_id bigint NOT NULL REFERENCES exam_attempt(id),
  question_id bigint NOT NULL REFERENCES exam_question(id),
  answer jsonb,
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  saved_at timestamptz,
  score numeric(5,2) CHECK (score BETWEEN 0 AND 100),
  PRIMARY KEY (attempt_id, question_id),
  FOREIGN KEY (exam_id, attempt_id) REFERENCES exam_attempt(exam_id, id),
  FOREIGN KEY (exam_id, question_id) REFERENCES exam_question(exam_id, id),
  CHECK (answer IS NULL OR jsonb_typeof(answer) = 'object'),
  CHECK ((version = 0 AND saved_at IS NULL AND answer IS NULL) OR (version > 0 AND saved_at IS NOT NULL))
);

CREATE TABLE exam_grade_revision (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attempt_id bigint NOT NULL,
  question_id bigint NOT NULL,
  grader_id bigint NOT NULL REFERENCES app_user(id),
  old_score numeric(5,2) CHECK (old_score BETWEEN 0 AND 100),
  new_score numeric(5,2) NOT NULL CHECK (new_score BETWEEN 0 AND 100),
  reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
  graded_at timestamptz NOT NULL,
  FOREIGN KEY (attempt_id, question_id) REFERENCES exam_answer(attempt_id, question_id)
);

CREATE TABLE exam_request (
  actor_id bigint NOT NULL REFERENCES app_user(id),
  scope varchar(40) NOT NULL,
  request_key varchar(100) NOT NULL,
  request_digest varchar(64) NOT NULL,
  response jsonb,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (actor_id, scope, request_key),
  CHECK (response IS NULL OR jsonb_typeof(response) = 'object')
);

CREATE INDEX ix_exam_course ON exam(course_id, id DESC);
CREATE INDEX ix_exam_pending_results ON exam(course_id) WHERE published_at IS NOT NULL AND results_published_at IS NULL;
CREATE INDEX ix_exam_recipient_student ON exam_recipient(student_id, exam_id DESC);
CREATE INDEX ix_exam_active_deadline ON exam_attempt(deadline_at, id) WHERE submitted_at IS NULL;
CREATE INDEX ix_exam_grade_history ON exam_grade_revision(attempt_id, question_id, id);
CREATE INDEX ix_exam_request_expiry ON exam_request(expires_at);
