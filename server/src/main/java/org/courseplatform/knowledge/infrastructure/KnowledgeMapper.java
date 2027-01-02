package org.courseplatform.knowledge.infrastructure;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.courseplatform.knowledge.api.KnowledgePort.ActivePoint;
import org.courseplatform.knowledge.application.KnowledgeGraph.Chapter;
import org.courseplatform.knowledge.application.KnowledgeGraph.Edge;
import org.courseplatform.knowledge.application.KnowledgeGraph.EdgeKind;
import org.courseplatform.knowledge.application.KnowledgeGraph.Node;
import org.courseplatform.knowledge.application.KnowledgeGraph.NodeStatus;

import java.util.Collection;
import java.util.List;

@Mapper
public interface KnowledgeMapper {
    String CHAPTER_FIELDS = "id::text AS id, name, sort_order, version";
    String NODE_FIELDS = "id::text AS id, chapter_id::text AS chapter_id, name, description, status, version";
    String EDGE_FIELDS = "id::text AS id, source_id::text AS source_id, target_id::text AS target_id, kind";

    @Select("SELECT " + CHAPTER_FIELDS + " FROM chapter WHERE course_id=#{course} ORDER BY sort_order,id")
    List<Chapter> chapters(long course);

    @Select("SELECT " + NODE_FIELDS + " FROM knowledge_node WHERE course_id=#{course} ORDER BY chapter_id,id")
    List<Node> nodes(long course);

    @Select("""
            SELECT id::text AS id, name FROM knowledge_node
            WHERE course_id=#{course} AND status='ACTIVE' ORDER BY name, knowledge_node.id
            """)
    List<ActivePoint> activePoints(long course);

    @Select("SELECT " + EDGE_FIELDS + " FROM knowledge_edge WHERE course_id=#{course} ORDER BY id")
    List<Edge> edges(long course);

    @Select("SELECT EXISTS(SELECT 1 FROM chapter WHERE course_id=#{course} AND id=#{id})")
    boolean hasChapter(@Param("course") long course, @Param("id") long id);

    @Select("""
            SELECT EXISTS(SELECT 1 FROM knowledge_graph_revision WHERE course_id=#{course})
                OR EXISTS(SELECT 1 FROM chapter WHERE course_id=#{course})
            """)
    boolean hasGraph(long course);

    @Insert("INSERT INTO knowledge_graph_revision(course_id) VALUES(#{course}) ON CONFLICT (course_id) DO NOTHING")
    void ensureRevision(long course);

    // UPDATE acquires the revision row lock and holds it until the surrounding transaction ends.
    @Update("UPDATE knowledge_graph_revision SET revision=revision+1 WHERE course_id=#{course}")
    void advanceRevision(long course);

    @Select(value = """
            INSERT INTO chapter(course_id,name,sort_order) VALUES(#{course},#{name},#{order})
            RETURNING
            """ + CHAPTER_FIELDS, affectData = true)
    @Options(flushCache = Options.FlushCachePolicy.TRUE, useCache = false)
    Chapter insertChapter(@Param("course") long course, @Param("name") String name, @Param("order") int order);

    @Select(value = """
            UPDATE chapter SET name=#{name},sort_order=#{order},version=version+1
            WHERE course_id=#{course} AND id=#{id} AND version=#{version}
            RETURNING
            """ + CHAPTER_FIELDS, affectData = true)
    @Options(flushCache = Options.FlushCachePolicy.TRUE, useCache = false)
    Chapter updateChapter(@Param("course") long course, @Param("id") long id, @Param("name") String name,
                          @Param("order") int order, @Param("version") int version);

    @Select("SELECT " + NODE_FIELDS + " FROM knowledge_node WHERE course_id=#{course} AND id=#{id}")
    Node node(@Param("course") long course, @Param("id") long id);

    @Select(value = """
            INSERT INTO knowledge_node(course_id,chapter_id,name,description,status)
            VALUES(#{course},#{chapter},#{name},#{description},#{status})
            RETURNING
            """ + NODE_FIELDS, affectData = true)
    @Options(flushCache = Options.FlushCachePolicy.TRUE, useCache = false)
    Node insertNode(@Param("course") long course, @Param("chapter") long chapter, @Param("name") String name,
                    @Param("description") String description, @Param("status") NodeStatus status);

    @Select(value = """
            UPDATE knowledge_node SET chapter_id=#{chapter},name=#{name},description=#{description},status=#{status},version=version+1
            WHERE course_id=#{course} AND id=#{id} AND version=#{version}
            RETURNING
            """ + NODE_FIELDS, affectData = true)
    @Options(flushCache = Options.FlushCachePolicy.TRUE, useCache = false)
    Node updateNode(@Param("course") long course, @Param("id") long id, @Param("chapter") long chapter,
                    @Param("name") String name, @Param("description") String description,
                    @Param("status") NodeStatus status, @Param("version") int version);

    @Select("""
            <script>
            SELECT count(*) FROM knowledge_node WHERE course_id=#{course} AND status='ACTIVE' AND id IN
            <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
            </script>
            """)
    int countActiveNodes(@Param("course") long course, @Param("ids") Collection<Long> ids);

    @Select("""
            WITH RECURSIVE reachable(id) AS (
                SELECT CAST(#{start} AS bigint)
                UNION
                SELECT edge.target_id FROM reachable
                JOIN knowledge_edge edge ON edge.source_id=reachable.id
                WHERE edge.course_id=#{course} AND edge.kind='PREREQUISITE'
            )
            SELECT EXISTS(SELECT 1 FROM reachable WHERE id=#{end})
            """)
    boolean reaches(@Param("course") long course, @Param("start") long start, @Param("end") long end);

    @Select(value = """
            INSERT INTO knowledge_edge(course_id,source_id,target_id,kind) VALUES(#{course},#{source},#{target},#{kind})
            ON CONFLICT (course_id,kind,source_id,target_id) DO NOTHING
            RETURNING
            """ + EDGE_FIELDS, affectData = true)
    @Options(flushCache = Options.FlushCachePolicy.TRUE, useCache = false)
    Edge insertEdge(@Param("course") long course, @Param("source") long source,
                    @Param("target") long target, @Param("kind") EdgeKind kind);

    @Delete("DELETE FROM knowledge_edge WHERE course_id=#{course} AND id=#{id}")
    int deleteEdge(@Param("course") long course, @Param("id") long id);
}
