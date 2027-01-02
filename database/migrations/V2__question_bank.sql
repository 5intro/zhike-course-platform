CREATE TABLE question_type (
  type_code varchar(24) PRIMARY KEY CHECK (type_code IN ('SINGLE_CHOICE','MULTI_CHOICE','TRUE_FALSE','SHORT_ANSWER')),
  display_name varchar(40) NOT NULL CHECK (btrim(display_name) <> ''),
  sort_order integer NOT NULL UNIQUE
);

INSERT INTO question_type(type_code, display_name, sort_order) VALUES
  ('SINGLE_CHOICE', '单选题', 1),
  ('MULTI_CHOICE', '多选题', 2),
  ('TRUE_FALSE', '判断题', 3),
  ('SHORT_ANSWER', '简答题', 4);

CREATE TABLE question_type_name (
  course_id bigint NOT NULL REFERENCES course(id),
  type_code varchar(24) NOT NULL REFERENCES question_type(type_code),
  display_name varchar(40) NOT NULL CHECK (btrim(display_name) <> ''),
  PRIMARY KEY (course_id, type_code)
);

CREATE TABLE question (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL REFERENCES course(id),
  type_code varchar(24) NOT NULL REFERENCES question_type(type_code),
  status varchar(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','AVAILABLE','DISABLED')),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version > 0),
  created_by bigint NOT NULL REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE question_version (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  question_id bigint NOT NULL REFERENCES question(id),
  version_no integer NOT NULL CHECK (version_no > 0),
  difficulty varchar(10) NOT NULL CHECK (difficulty IN ('EASY','MEDIUM','HARD')),
  stem varchar(4000) NOT NULL CHECK (btrim(stem) <> ''),
  explanation varchar(4000) NOT NULL DEFAULT '',
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'
    AND content ? 'answer' AND content->'answer' <> 'null'::jsonb),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (question_id, version_no)
);

-- The parent and its first snapshot are inserted in the same transaction.
ALTER TABLE question ADD CONSTRAINT fk_question_current_version
  FOREIGN KEY (id, current_version) REFERENCES question_version(question_id, version_no)
  DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION prevent_question_version_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Question versions are immutable';
END;
$$;

CREATE TRIGGER question_version_immutable
  BEFORE UPDATE OR DELETE ON question_version
  FOR EACH ROW EXECUTE FUNCTION prevent_question_version_change();

CREATE INDEX ix_question_course_page ON question(course_id, id DESC);
CREATE INDEX ix_question_course_type_page ON question(course_id, type_code, id DESC);
