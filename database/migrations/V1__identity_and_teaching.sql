CREATE TABLE app_user (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_name varchar(64) NOT NULL UNIQUE,
  student_no varchar(40) UNIQUE,
  display_name varchar(80) NOT NULL,
  password_hash varchar(100) NOT NULL,
  role varchar(16) NOT NULL CHECK (role IN ('ADMIN','TEACHER','STUDENT')),
  status varchar(16) NOT NULL CHECK (status IN ('PENDING','ACTIVE','REJECTED','DISABLED')),
  must_change_password boolean NOT NULL DEFAULT true,
  credential_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'STUDENT' AND student_no IS NOT NULL) OR (role <> 'STUDENT' AND student_no IS NULL))
);
CREATE TABLE course (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(40) NOT NULL,
  term varchar(40) NOT NULL,
  title varchar(120) NOT NULL,
  intro varchar(2000) NOT NULL DEFAULT '',
  syllabus text NOT NULL DEFAULT '',
  status varchar(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','OPEN','ARCHIVED')),
  version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(code, term)
);
CREATE TABLE course_teacher (
  course_id bigint NOT NULL REFERENCES course(id),
  teacher_id bigint NOT NULL REFERENCES app_user(id),
  PRIMARY KEY(course_id, teacher_id)
);
CREATE TABLE teaching_class (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(100) NOT NULL,
  grade varchar(20) NOT NULL,
  major varchar(100) NOT NULL,
  head_teacher_id bigint NOT NULL REFERENCES app_user(id),
  founded_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE class_member (
  class_id bigint NOT NULL REFERENCES teaching_class(id),
  student_id bigint NOT NULL REFERENCES app_user(id),
  active boolean NOT NULL DEFAULT true,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY(class_id, student_id)
);
CREATE TABLE course_class (
  course_id bigint NOT NULL REFERENCES course(id),
  class_id bigint NOT NULL REFERENCES teaching_class(id),
  PRIMARY KEY(course_id, class_id)
);
CREATE TABLE enrollment (
  course_id bigint NOT NULL REFERENCES course(id),
  student_id bigint NOT NULL REFERENCES app_user(id),
  active boolean NOT NULL DEFAULT true,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY(course_id, student_id)
);
CREATE TABLE import_job (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id bigint NOT NULL REFERENCES app_user(id),
  course_id bigint NOT NULL REFERENCES course(id),
  class_id bigint NOT NULL REFERENCES teaching_class(id),
  file_hash varchar(64) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'PREVIEW' CHECK(status IN ('PREVIEW','CONFIRMED')),
  confirm_key varchar(100),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  confirmed_at timestamptz
);
CREATE TABLE import_row (
  job_id bigint NOT NULL REFERENCES import_job(id),
  row_no integer NOT NULL,
  student_no varchar(40) NOT NULL,
  display_name varchar(80) NOT NULL,
  error varchar(300) NOT NULL DEFAULT '',
  student_id bigint REFERENCES app_user(id),
  created_account boolean NOT NULL DEFAULT false,
  PRIMARY KEY(job_id, row_no)
);
CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id bigint NOT NULL REFERENCES app_user(id),
  action varchar(80) NOT NULL,
  object_type varchar(40) NOT NULL,
  object_id varchar(80) NOT NULL,
  detail varchar(500) NOT NULL DEFAULT '',
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_course_teacher_teacher ON course_teacher(teacher_id, course_id);
CREATE INDEX ix_class_head_teacher ON teaching_class(head_teacher_id, id);
CREATE INDEX ix_class_member_student ON class_member(student_id, active);
CREATE INDEX ix_enrollment_student ON enrollment(student_id, active, course_id);
CREATE INDEX ix_import_job_actor ON import_job(actor_id, created_at DESC);
CREATE INDEX ix_audit_object ON audit_log(object_type, object_id, occurred_at DESC);
