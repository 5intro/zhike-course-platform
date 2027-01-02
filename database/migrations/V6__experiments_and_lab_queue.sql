CREATE TABLE experiment (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id bigint NOT NULL REFERENCES course(id),
    created_by bigint NOT NULL REFERENCES app_user(id),
    revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
    draft_version_id bigint,
    published_version_id bigint,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (draft_version_id IS NULL OR draft_version_id IS DISTINCT FROM published_version_id)
);
CREATE INDEX ix_experiment_course ON experiment(course_id, id DESC);

CREATE TABLE experiment_version (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    experiment_id bigint NOT NULL REFERENCES experiment(id),
    version_no integer NOT NULL CHECK (version_no >= 1),
    title varchar(120) NOT NULL CHECK (length(title) > 0),
    description varchar(12000) NOT NULL CHECK (length(description) > 0),
    input_description varchar(4000) NOT NULL CHECK (length(input_description) > 0),
    output_description varchar(4000) NOT NULL CHECK (length(output_description) > 0),
    opens_at timestamptz NOT NULL,
    closes_at timestamptz NOT NULL CHECK (closes_at > opens_at),
    time_limit_ms integer NOT NULL CHECK (time_limit_ms BETWEEN 50 AND 5000),
    memory_limit_mib integer NOT NULL CHECK (memory_limit_mib BETWEEN 16 AND 128),
    language varchar(8) NOT NULL DEFAULT 'c' CHECK (language = 'c'),
    comparator_version varchar(32) NOT NULL DEFAULT 'EXACT_LF_V1' CHECK (comparator_version = 'EXACT_LF_V1'),
    published_at timestamptz,
    UNIQUE (id, experiment_id),
    UNIQUE (experiment_id, version_no)
);
ALTER TABLE experiment ADD FOREIGN KEY (draft_version_id, id)
    REFERENCES experiment_version(id, experiment_id);
ALTER TABLE experiment ADD FOREIGN KEY (published_version_id, id)
    REFERENCES experiment_version(id, experiment_id);

CREATE TABLE experiment_class (
    version_id bigint NOT NULL REFERENCES experiment_version(id),
    class_id bigint NOT NULL REFERENCES teaching_class(id),
    PRIMARY KEY (version_id, class_id)
);

CREATE TABLE experiment_knowledge (
    version_id bigint NOT NULL REFERENCES experiment_version(id),
    knowledge_point_id bigint NOT NULL CHECK (knowledge_point_id > 0),
    PRIMARY KEY (version_id, knowledge_point_id)
);

CREATE TABLE experiment_recipient (
    version_id bigint NOT NULL REFERENCES experiment_version(id),
    student_id bigint NOT NULL REFERENCES app_user(id),
    PRIMARY KEY (version_id, student_id)
);
CREATE INDEX ix_experiment_recipient_student ON experiment_recipient(student_id, version_id);

CREATE TABLE experiment_case (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    version_id bigint NOT NULL REFERENCES experiment_version(id),
    case_number integer NOT NULL CHECK (case_number BETWEEN 1 AND 10),
    visibility varchar(8) NOT NULL CHECK (visibility IN ('PUBLIC','HIDDEN')),
    stdin text NOT NULL CHECK (octet_length(stdin) <= 131072),
    expected_output text NOT NULL CHECK (octet_length(expected_output) <= 65536),
    UNIQUE (version_id, case_number),
    UNIQUE (id, version_id)
);

CREATE TABLE lab_queue_gate (
    id integer PRIMARY KEY CHECK (id = 1)
);
INSERT INTO lab_queue_gate (id) VALUES (1);

CREATE TABLE lab_submission (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    experiment_id bigint NOT NULL REFERENCES experiment(id),
    experiment_version_id bigint NOT NULL,
    student_id bigint NOT NULL REFERENCES app_user(id),
    kind varchar(8) NOT NULL CHECK (kind IN ('SAMPLE','FORMAL')),
    language varchar(8) NOT NULL CHECK (language = 'c'),
    source_code text NOT NULL CHECK (octet_length(source_code) BETWEEN 1 AND 65536),
    status varchar(16) NOT NULL DEFAULT 'QUEUED'
        CHECK (status IN ('QUEUED','COMPILING','RUNNING','COMPLETED','INFRA_FAILED','CANCELLED')),
    verdict varchar(8) CHECK (verdict IN ('AC','WA','CE','RE','TLE','MLE','OLE')),
    score numeric(5,2) CHECK (score BETWEEN 0 AND 100),
    run_time_ms integer CHECK (run_time_ms >= 0),
    peak_memory_kib integer CHECK (peak_memory_kib >= 0),
    compile_message text CHECK (octet_length(compile_message) <= 65536),
    runner_issue varchar(24) CHECK (runner_issue IN ('UNAVAILABLE','REJECTED','MISSING_JOB')),
    attempt_generation integer NOT NULL DEFAULT 1 CHECK (attempt_generation BETWEEN 1 AND 3),
    lease_id varchar(36),
    lease_until timestamptz,
    next_poll_at timestamptz NOT NULL DEFAULT now(),
    runner_token varchar(160),
    rejudged_from_id bigint,
    rejudge_reason varchar(500),
    rejudge_actor_id bigint REFERENCES app_user(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    UNIQUE (id, experiment_id, student_id),
    UNIQUE (id, experiment_version_id),
    FOREIGN KEY (experiment_version_id, experiment_id) REFERENCES experiment_version(id, experiment_id),
    FOREIGN KEY (rejudged_from_id, experiment_id, student_id) REFERENCES lab_submission(id, experiment_id, student_id),
    CHECK ((rejudged_from_id IS NULL AND rejudge_reason IS NULL AND rejudge_actor_id IS NULL)
        OR (rejudged_from_id IS NOT NULL AND rejudge_reason IS NOT NULL AND rejudge_actor_id IS NOT NULL AND kind = 'FORMAL')),
    CHECK ((status = 'COMPLETED') = (verdict IS NOT NULL)),
    CHECK ((status = 'COMPLETED' AND kind = 'FORMAL') = (score IS NOT NULL)),
    CHECK ((status IN ('COMPLETED','INFRA_FAILED','CANCELLED')) = (finished_at IS NOT NULL)),
    CHECK ((lease_id IS NULL) = (lease_until IS NULL)),
    CHECK (lease_id IS NULL OR status IN ('COMPILING','RUNNING'))
);
CREATE UNIQUE INDEX ux_lab_single_execution ON lab_submission ((true)) WHERE status IN ('COMPILING','RUNNING');
CREATE UNIQUE INDEX ux_lab_student_inflight ON lab_submission(student_id) WHERE status IN ('QUEUED','COMPILING','RUNNING');
CREATE UNIQUE INDEX ux_lab_effective_rejudge ON lab_submission(rejudged_from_id)
    WHERE rejudged_from_id IS NOT NULL AND status NOT IN ('INFRA_FAILED','CANCELLED');
CREATE INDEX ix_lab_queue ON lab_submission(id) WHERE status = 'QUEUED';
CREATE INDEX ix_lab_history ON lab_submission(experiment_id, student_id, id DESC);
CREATE INDEX ix_lab_experiment ON lab_submission(experiment_id, id DESC);

CREATE TABLE lab_job_attempt (
    submission_id bigint NOT NULL REFERENCES lab_submission(id),
    generation integer NOT NULL CHECK (generation BETWEEN 1 AND 3),
    status varchar(16) NOT NULL CHECK (status IN ('ACTIVE','COMPLETED','INFRA_FAILED','CANCELLED')),
    started_at timestamptz NOT NULL,
    finished_at timestamptz,
    PRIMARY KEY (submission_id, generation),
    CHECK ((status = 'ACTIVE') = (finished_at IS NULL))
);

CREATE TABLE lab_case_result (
    submission_id bigint NOT NULL,
    experiment_version_id bigint NOT NULL,
    case_id bigint NOT NULL,
    verdict varchar(8) NOT NULL CHECK (verdict IN ('AC','WA','RE','TLE','MLE','OLE')),
    run_time_ms integer CHECK (run_time_ms >= 0),
    peak_memory_kib integer CHECK (peak_memory_kib >= 0),
    stdout text CHECK (octet_length(stdout) <= 65536),
    stderr text CHECK (octet_length(stderr) <= 65536),
    PRIMARY KEY (submission_id, case_id),
    FOREIGN KEY (submission_id, experiment_version_id) REFERENCES lab_submission(id, experiment_version_id),
    FOREIGN KEY (case_id, experiment_version_id) REFERENCES experiment_case(id, version_id)
);

CREATE TABLE lab_idempotency (
    actor_id bigint NOT NULL REFERENCES app_user(id),
    scope varchar(100) NOT NULL,
    request_key varchar(100) NOT NULL,
    request_hash varchar(64) NOT NULL,
    object_id bigint NOT NULL CHECK (object_id > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (actor_id, scope, request_key)
);
