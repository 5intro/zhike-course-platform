CREATE TABLE assignment (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id bigint NOT NULL REFERENCES course(id),
    draft_version integer,
    published_version integer
);

CREATE TABLE assignment_version (
    assignment_id bigint NOT NULL REFERENCES assignment(id),
    version_no integer NOT NULL CHECK (version_no > 0),
    title varchar(120) NOT NULL,
    requirements varchar(8000) NOT NULL,
    opens_at timestamptz NOT NULL,
    due_at timestamptz NOT NULL,
    reason varchar(500) NOT NULL,
    created_at timestamptz NOT NULL,
    published_at timestamptz,
    PRIMARY KEY (assignment_id, version_no),
    CHECK (opens_at < due_at)
);

ALTER TABLE assignment
    ADD FOREIGN KEY (id, draft_version) REFERENCES assignment_version(assignment_id, version_no),
    ADD FOREIGN KEY (id, published_version) REFERENCES assignment_version(assignment_id, version_no);

-- Business IDs in a draft are selections. The owning modules validate them at release.
CREATE TABLE assignment_version_class (
    assignment_id bigint NOT NULL,
    version_no integer NOT NULL,
    class_id bigint NOT NULL CHECK (class_id > 0),
    PRIMARY KEY (assignment_id, version_no, class_id),
    FOREIGN KEY (assignment_id, version_no) REFERENCES assignment_version(assignment_id, version_no)
);

CREATE TABLE assignment_knowledge (
    assignment_id bigint NOT NULL,
    version_no integer NOT NULL,
    knowledge_id bigint NOT NULL CHECK (knowledge_id > 0),
    PRIMARY KEY (assignment_id, version_no, knowledge_id),
    FOREIGN KEY (assignment_id, version_no) REFERENCES assignment_version(assignment_id, version_no)
);

CREATE TABLE assignment_recipient (
    assignment_id bigint NOT NULL REFERENCES assignment(id),
    student_id bigint NOT NULL REFERENCES app_user(id),
    PRIMARY KEY (assignment_id, student_id)
);

CREATE TABLE assignment_submission (
    assignment_id bigint NOT NULL,
    student_id bigint NOT NULL,
    submission_no integer NOT NULL CHECK (submission_no > 0),
    assignment_version_no integer NOT NULL,
    request_key uuid NOT NULL,
    body varchar(16000) NOT NULL,
    submitted_at timestamptz NOT NULL,
    PRIMARY KEY (assignment_id, student_id, submission_no),
    UNIQUE (assignment_id, student_id, request_key),
    FOREIGN KEY (assignment_id, student_id) REFERENCES assignment_recipient(assignment_id, student_id),
    FOREIGN KEY (assignment_id, assignment_version_no) REFERENCES assignment_version(assignment_id, version_no)
);

CREATE TABLE ai_assignment_analysis (
    assignment_id bigint NOT NULL,
    student_id bigint NOT NULL,
    version_no integer NOT NULL,
    answer varchar(8000) NOT NULL,
    PRIMARY KEY (assignment_id, student_id, version_no),
    FOREIGN KEY (assignment_id, student_id) REFERENCES assignment_recipient(assignment_id, student_id),
    FOREIGN KEY (assignment_id, version_no) REFERENCES assignment_version(assignment_id, version_no)
);

CREATE INDEX ix_assignment_course ON assignment(course_id, id);
CREATE INDEX ix_assignment_recipient_student ON assignment_recipient(student_id, assignment_id);
