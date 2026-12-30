package org.courseplatform.platform.web;

import java.util.List;

public record PageResult<T>(List<T> items, long total, int page, int pageSize) {
    public static int offset(int page, int pageSize) {
        if (page < 1 || page > 10000 || pageSize < 1 || pageSize > 100) throw ApiException.invalid("分页范围不合法");
        return (page - 1) * pageSize;
    }
}
