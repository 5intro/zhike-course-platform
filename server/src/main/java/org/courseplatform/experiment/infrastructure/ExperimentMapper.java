package org.courseplatform.experiment.infrastructure;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.courseplatform.experiment.application.ExperimentModels.Edit;
import org.courseplatform.experiment.application.ExperimentModels.Visibility;

import java.time.OffsetDateTime;
import java.util.List;

@Mapper
public interface ExperimentMapper {
    record Experiment(long id, long courseId, int revision, Long draftVersionId, Long publishedVersionId) {}
    record Version(long id, long experimentId, int versionNo, String title, String description,
                   String inputDescription, String outputDescription, OffsetDateTime opensAt,
                   OffsetDateTime closesAt, int timeLimitMs, int memoryLimitMiB, String language,
                   String comparatorVersion, OffsetDateTime publishedAt) {}
    record TestCase(long id, int caseNumber, Visibility visibility, String stdin, String expectedOutput) {}

    String EXPERIMENT_FIELDS = "e.id,e.course_id,e.revision,e.draft_version_id,e.published_version_id";
    String COURSE_FILTER = """
            FROM experiment e
            WHERE e.course_id=#{course} AND (
                #{teacher} OR EXISTS (
                    SELECT 1 FROM experiment_recipient r
                    WHERE r.version_id=e.published_version_id AND r.student_id=#{actor}
                )
            )
            """;

    @Select("SELECT " + EXPERIMENT_FIELDS + " FROM experiment e WHERE e.id=#{id}")
    Experiment experiment(long id);

    @Select("SELECT " + EXPERIMENT_FIELDS + " FROM experiment e WHERE e.id=#{id} FOR UPDATE")
    Experiment lock(long id);

    @Select("SELECT " + EXPERIMENT_FIELDS + " " + COURSE_FILTER + " ORDER BY e.id DESC LIMIT #{limit} OFFSET #{offset}")
    List<Experiment> list(@Param("course") long course, @Param("actor") long actor, @Param("teacher") boolean teacher,
                          @Param("limit") int limit, @Param("offset") int offset);

    @Select("SELECT count(*) " + COURSE_FILTER)
    long count(@Param("course") long course, @Param("actor") long actor, @Param("teacher") boolean teacher);

    @Select("SELECT id,experiment_id,version_no,title,description,input_description,output_description,opens_at," +
            "closes_at,time_limit_ms,memory_limit_mib,language,comparator_version,published_at FROM experiment_version WHERE id=#{id}")
    Version version(long id);

    @Select(value = """
            INSERT INTO experiment(course_id,created_by) VALUES (#{course},#{actor}) RETURNING id
            """, affectData = true)
    long create(@Param("course") long course, @Param("actor") long actor);

    @Select(value = """
            INSERT INTO experiment_version(experiment_id,version_no,title,description,input_description,
                output_description,opens_at,closes_at,time_limit_ms,memory_limit_mib)
            VALUES(#{experiment},#{number},#{form.title},#{form.description},#{form.inputDescription},
                #{form.outputDescription},#{form.opensAt},#{form.closesAt},#{form.timeLimitMs},#{form.memoryLimitMiB})
            RETURNING id
            """, affectData = true)
    long createVersion(@Param("experiment") long experiment, @Param("number") int number, @Param("form") Edit form);

    @Update("""
            UPDATE experiment_version SET title=#{form.title},description=#{form.description},
                input_description=#{form.inputDescription},output_description=#{form.outputDescription},
                opens_at=#{form.opensAt},closes_at=#{form.closesAt},
                time_limit_ms=#{form.timeLimitMs},memory_limit_mib=#{form.memoryLimitMiB}
            WHERE id=#{id} AND published_at IS NULL
            """)
    int editVersion(@Param("id") long id, @Param("form") Edit form);

    @Update("UPDATE experiment SET draft_version_id=#{draft},revision=revision+1 WHERE id=#{experiment}")
    void setDraft(@Param("experiment") long experiment, @Param("draft") long draft);

    @Update("UPDATE experiment_version SET published_at=#{now} WHERE id=#{id} AND published_at IS NULL")
    int freeze(@Param("id") long id, @Param("now") OffsetDateTime now);

    @Update("""
            UPDATE experiment SET draft_version_id=NULL,published_version_id=#{version},revision=revision+1
            WHERE id=#{experiment}
            """)
    void setPublished(@Param("experiment") long experiment, @Param("version") long version);

    @Select("SELECT class_id FROM experiment_class WHERE version_id=#{version} ORDER BY class_id")
    List<Long> classes(long version);

    @Select("SELECT knowledge_point_id FROM experiment_knowledge WHERE version_id=#{version} ORDER BY knowledge_point_id")
    List<Long> knowledgePoints(long version);

    @Select("""
            SELECT id,case_number,visibility,stdin,expected_output FROM experiment_case
            WHERE version_id=#{version} AND (#{includeAll} OR visibility=#{visibility}) ORDER BY case_number
            """)
    List<TestCase> cases(@Param("version") long version, @Param("includeAll") boolean includeAll,
                         @Param("visibility") Visibility visibility);

    @Delete("DELETE FROM experiment_class WHERE version_id=#{version}")
    void deleteClasses(long version);

    @Delete("DELETE FROM experiment_knowledge WHERE version_id=#{version}")
    void deleteKnowledge(long version);

    @Delete("DELETE FROM experiment_case WHERE version_id=#{version}")
    void deleteCases(long version);

    @Insert("INSERT INTO experiment_class(version_id,class_id) VALUES(#{version},#{classId})")
    void addClass(@Param("version") long version, @Param("classId") long classId);

    @Insert("INSERT INTO experiment_knowledge(version_id,knowledge_point_id) VALUES(#{version},#{knowledgeId})")
    void addKnowledge(@Param("version") long version, @Param("knowledgeId") long knowledgeId);

    @Insert("""
            INSERT INTO experiment_case(version_id,case_number,visibility,stdin,expected_output)
            VALUES(#{version},#{number},#{visibility},#{stdin},#{expectedOutput})
            """)
    void addCase(@Param("version") long version, @Param("number") int number,
                 @Param("visibility") Visibility visibility, @Param("stdin") String stdin,
                 @Param("expectedOutput") String expectedOutput);

    @Insert("""
            <script>
            INSERT INTO experiment_recipient(version_id,student_id) VALUES
            <foreach collection="students" item="student" separator=",">(#{version},#{student})</foreach>
            </script>
            """)
    void addRecipients(@Param("version") long version, @Param("students") List<Long> students);

    @Select("SELECT EXISTS(SELECT 1 FROM experiment_recipient WHERE version_id=#{version} AND student_id=#{student})")
    boolean hasRecipient(@Param("version") long version, @Param("student") long student);

    @Select("""
            SELECT EXISTS(
              SELECT 1 FROM experiment e JOIN experiment_version v ON v.id=e.published_version_id
               WHERE e.course_id=#{course} AND v.closes_at>#{now}
              UNION ALL
              SELECT 1 FROM experiment e JOIN lab_submission s ON s.experiment_id=e.id
               WHERE e.course_id=#{course} AND s.status IN ('QUEUED','COMPILING','RUNNING')
            )
            """)
    boolean blocksArchive(@Param("course") long course, @Param("now") OffsetDateTime now);
}
