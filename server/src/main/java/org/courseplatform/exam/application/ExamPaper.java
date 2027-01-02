package org.courseplatform.exam.application;

import static org.courseplatform.exam.domain.ExamModels.GradingRule.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import org.courseplatform.exam.api.ExamQuestionSource;
import org.courseplatform.exam.api.ExamQuestionSource.Answer;
import org.courseplatform.exam.api.ExamQuestionSource.Type;
import org.courseplatform.exam.domain.ExamModels.PaperQuestion;
import org.courseplatform.exam.domain.ExamModels.QuestionVersion;
import org.courseplatform.exam.domain.ExamModels.Snapshot;
import org.courseplatform.exam.domain.ExamModels.StudentQuestion;
import org.courseplatform.exam.domain.ExamRules;
import org.courseplatform.exam.infrastructure.ExamMapper;
import org.courseplatform.exam.infrastructure.ExamMapper.QuestionRow;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class ExamPaper {
    private final ObjectProvider<ExamQuestionSource> providers;
    private final ObjectMapper json;
    private final ExamMapper exams;

    ExamPaper(ObjectProvider<ExamQuestionSource> providers, ObjectMapper json, ExamMapper exams) {
        this.providers = providers;
        this.json = json;
        this.exams = exams;
    }

    private ExamQuestionSource bank() {
        var provider = providers.getIfAvailable();
        if (provider == null) throw new ApiException(503, "EXAM_QUESTION_SOURCE_UNAVAILABLE", "考试题库暂未接通，草稿可保留");
        return provider;
    }

    PageResult<ExamQuestionSource.Candidate> search(long course, String q, int page, int size) {
        PageResult.offset(page, size);
        if (!ExamRules.validText(q, 120)) throw ApiException.invalid("搜索内容无效或过长");
        return bank().search(course, q.strip(), page, size);
    }

    List<PaperQuestion> preview(long course, List<QuestionRow> picks, boolean published) {
        if (published) return picks.stream().map(row -> paper(row, true)).toList();
        return resolve(course, picks).stream().map(source -> view(source.row(), source.versionId(), source.snapshot(), true)).toList();
    }

    List<Resolved> confirmed(long course, List<QuestionRow> picks, List<QuestionVersion> preview) {
        var expected = expectedVersions(picks, preview);
        var resolved = resolve(course, picks);
        for (int index = 0; index < resolved.size(); index++) {
            if (resolved.get(index).versionId() != expected.get(index)) {
                throw new ApiException(409, "EXAM_QUESTION_VERSION_CHANGED", "试题版本已变化，请重新预览整张试卷后再确认发布");
            }
        }
        return resolved;
    }

    void freeze(List<Resolved> resolved) {
        for (var source : resolved) {
            exams.freezeQuestion(source.row().id(), source.versionId(), json.writeValueAsString(source.snapshot()));
        }
    }

    private List<Long> expectedVersions(List<QuestionRow> picks, List<QuestionVersion> preview) {
        if (picks.size() != preview.size()) throw ApiException.invalid("预览题目必须覆盖当前试卷");
        var versionIds = new ArrayList<Long>(picks.size());
        for (int index = 0; index < picks.size(); index++) {
            var entry = preview.get(index);
            if (ExamRules.id(entry.questionId()) != picks.get(index).sourceQuestionId()) {
                throw ApiException.invalid("预览题目编号及顺序必须与当前试卷一致");
            }
            versionIds.add(ExamRules.id(entry.versionId()));
        }
        return versionIds;
    }

    record Resolved(QuestionRow row, long versionId, Snapshot snapshot) {}

    private List<Resolved> resolve(long course, List<QuestionRow> picks) {
        if (picks.isEmpty()) return List.of();
        var ids = picks.stream().map(QuestionRow::sourceQuestionId).toList();
        var versions = new HashMap<Long, ExamQuestionSource.Snapshot>();
        var sourced = bank().findCurrentVersions(course, ids);
        if (sourced == null) throw badSource();
        for (var source : sourced) {
            if (source == null || !ids.contains(source.questionId()) || versions.put(source.questionId(), source) != null) {
                throw badSource();
            }
        }
        return picks.stream().map(row -> {
            var source = versions.get(row.sourceQuestionId());
            if (source == null) {
                throw new ApiException(409, "EXAM_QUESTION_NOT_SELECTABLE", "试卷中有不可选题目，请重新选题后预览");
            }
            var snapshot = checkedSnapshot(source);
            return new Resolved(row, source.versionId(), snapshot);
        }).toList();
    }

    private Snapshot checkedSnapshot(ExamQuestionSource.Snapshot source) {
        if (source.versionId() <= 0 || source.type() == null || !ExamRules.validText(source.stem(), 4000)
            || source.stem().isBlank() || !ExamRules.validText(source.explanation(), 4000)
            || source.options() == null || source.answerKey() == null) throw badSource();
        boolean choice = source.type() == Type.SINGLE_CHOICE || source.type() == Type.MULTIPLE_CHOICE;
        var ids = new HashSet<String>();
        if (choice ? source.options().size() < 2 || source.options().size() > 26 : !source.options().isEmpty()) throw badSource();
        for (var option : source.options()) {
            if (option == null || !ExamRules.validText(option.id(), 32) || option.id().isBlank()
                || !ids.add(option.id()) || !ExamRules.validText(option.text(), 500) || option.text().isBlank()) throw badSource();
        }
        var rule = source.type() == Type.SHORT_ANSWER ? MANUAL_V1 : EXACT_MATCH_V1;
        var snapshot = new Snapshot(source.type(), source.stem(), List.copyOf(source.options()),
            source.answerKey(), source.explanation(), rule);
        try {
            ExamRules.validateAnswer(snapshot, source.answerKey());
        } catch (ApiException invalid) {
            throw badSource();
        }
        return snapshot;
    }

    private ApiException badSource() {
        return ApiException.conflict("题库版本不完整或判分规则不受支持，请检查题目后重试");
    }

    Snapshot snapshot(QuestionRow row) {
        return json.readValue(row.snapshot(), Snapshot.class);
    }

    Answer answer(String encoded) {
        return encoded == null ? null : json.readValue(encoded, Answer.class);
    }

    String encode(Answer answer) {
        return answer == null ? null : json.writeValueAsString(answer);
    }

    PaperQuestion paper(QuestionRow row, boolean reveal) {
        return view(row, row.sourceVersionId(), snapshot(row), reveal);
    }

    private PaperQuestion view(QuestionRow row, long version, Snapshot snapshot, boolean reveal) {
        return new PaperQuestion(Long.toString(row.id()), Long.toString(row.sourceQuestionId()),
            Long.toString(version), snapshot.type(), snapshot.stem(), row.points(), snapshot.options(),
            reveal ? snapshot.answerKey() : null, reveal ? snapshot.explanation() : null);
    }

    StudentQuestion student(QuestionRow row) {
        var snapshot = snapshot(row);
        return new StudentQuestion(Long.toString(row.id()), snapshot.type(), snapshot.stem(),
            row.points(), snapshot.options());
    }
}
