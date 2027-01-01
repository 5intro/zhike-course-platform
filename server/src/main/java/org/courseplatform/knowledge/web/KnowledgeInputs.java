package org.courseplatform.knowledge.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.courseplatform.knowledge.application.KnowledgeGraph.EdgeKind;
import org.courseplatform.knowledge.application.KnowledgeGraph.NodeStatus;
import org.courseplatform.knowledge.application.KnowledgeService.ChapterDraft;
import org.courseplatform.knowledge.application.KnowledgeService.NodeDraft;
import org.courseplatform.platform.web.ApiException;

public final class KnowledgeInputs {
    private static final String ID = "[1-9][0-9]{0,18}";
    private static final java.util.regex.Pattern ID_PATTERN = java.util.regex.Pattern.compile(ID);

    private KnowledgeInputs() {}

    public record Chapter(@NotBlank @Pattern(regexp = ID) String courseId, @NotBlank @Size(max = 120) String name,
                          @NotNull @PositiveOrZero Integer sortOrder, @PositiveOrZero Integer version) {
        ChapterDraft draft() {
            return new ChapterDraft(name, sortOrder);
        }
    }

    public record Node(@NotBlank @Pattern(regexp = ID) String courseId, @NotBlank @Pattern(regexp = ID) String chapterId,
                       @NotBlank @Size(max = 120) String name, @NotNull @Size(max = 2000) String description,
                       @NotBlank @Pattern(regexp = "ACTIVE|INACTIVE") String status, @PositiveOrZero Integer version) {
        NodeDraft draft() {
            return new NodeDraft(id(chapterId), name, description, NodeStatus.valueOf(status));
        }
    }

    public record Edge(@NotBlank @Pattern(regexp = ID) String courseId, @NotBlank @Pattern(regexp = ID) String sourceId,
                       @NotBlank @Pattern(regexp = ID) String targetId,
                       @NotBlank @Pattern(regexp = "PREREQUISITE|RELATED") String kind) {
        EdgeKind edgeKind() {
            return EdgeKind.valueOf(kind);
        }
    }

    static long id(String value) {
        if (ID_PATTERN.matcher(value).matches()) {
            try {
                return Long.parseLong(value);
            } catch (NumberFormatException ignored) {
                throw ApiException.invalid("记录编号超出范围");
            }
        }
        throw ApiException.invalid("记录编号格式不正确");
    }

    static int version(Integer value) {
        if (value == null) throw ApiException.invalid("缺少编辑版本，请重新读取后修改");
        return value;
    }
}
