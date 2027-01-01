CREATE TABLE chapter (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL REFERENCES course(id),
  name varchar(120) NOT NULL CHECK (btrim(name) <> ''),
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  UNIQUE (course_id, id)
);
CREATE INDEX ix_chapter_course_order ON chapter(course_id, sort_order, id);

CREATE TABLE knowledge_node (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL,
  chapter_id bigint NOT NULL,
  name varchar(120) NOT NULL CHECK (btrim(name) <> ''),
  description varchar(2000) NOT NULL DEFAULT '',
  status varchar(8) NOT NULL CHECK (status IN ('ACTIVE', 'INACTIVE')),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  UNIQUE (course_id, id),
  FOREIGN KEY (course_id, chapter_id) REFERENCES chapter(course_id, id)
);
CREATE INDEX ix_knowledge_node_chapter ON knowledge_node(course_id, chapter_id, id);

CREATE TABLE knowledge_edge (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL,
  source_id bigint NOT NULL,
  target_id bigint NOT NULL,
  kind varchar(16) NOT NULL CHECK (kind IN ('PREREQUISITE', 'RELATED')),
  CHECK (source_id <> target_id),
  CHECK (kind <> 'RELATED' OR source_id < target_id),
  UNIQUE (course_id, kind, source_id, target_id),
  FOREIGN KEY (course_id, source_id) REFERENCES knowledge_node(course_id, id),
  FOREIGN KEY (course_id, target_id) REFERENCES knowledge_node(course_id, id)
);
CREATE INDEX ix_knowledge_edge_target ON knowledge_edge(course_id, target_id);

CREATE TABLE knowledge_graph_revision (
  course_id bigint PRIMARY KEY REFERENCES course(id),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
);
