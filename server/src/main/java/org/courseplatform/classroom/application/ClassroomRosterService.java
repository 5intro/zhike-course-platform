package org.courseplatform.classroom.application;

import org.courseplatform.classroom.api.ClassroomRosterPort;
import org.courseplatform.classroom.infrastructure.ClassroomRosterMapper;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
class ClassroomRosterService implements ClassroomRosterPort {
    private final ClassroomRosterMapper roster;

    ClassroomRosterService(ClassroomRosterMapper roster) {
        this.roster = roster;
    }

    @Override
    public boolean linkedClasses(long courseId, List<Long> classIds) {
        return !classIds.isEmpty() && roster.linkedClasses(courseId).containsAll(classIds);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public List<Long> activeStudents(long courseId, List<Long> classIds) {
        if (!linkedClasses(courseId, classIds) || roster.lockClasses(classIds).size() != classIds.size()) {
            throw ApiException.conflict("所选班级已不再关联课程，请刷新");
        }
        return roster.activeStudents(courseId, classIds);
    }
}
