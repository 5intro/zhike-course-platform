package org.courseplatform.platform.web;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.stream.IntStream;

public record AcademicOptions(List<String> codes, List<String> terms, List<String> grades,
                              List<String> majors, List<String> sections, LocalDate today) {
    public static AcademicOptions current() {
        return forDate(LocalDate.now(ZoneId.of("Asia/Shanghai")));
    }

    public static AcademicOptions forDate(LocalDate today) {
        int start = today.getYear() - (today.getMonthValue() < 9 ? 1 : 0);
        var terms = IntStream.rangeClosed(-1, 4).map(i -> start - i).boxed()
            .flatMap(y -> List.of(y+"-"+(y+1)+"-1", y+"-"+(y+1)+"-2").stream()).toList();
        return new AcademicOptions(
            List.of("CS101","CS102","CS201","CS202","CS301","JAVA101","SE101","SE201","DB101",
                    "AI101","MATH101","MATH102","ENG101","MUS101","MUS102","MUS201","ART101","PE101"),
            terms, IntStream.range(0, 8).mapToObj(i -> String.valueOf(today.getYear()-i)).toList(),
            List.of("软件工程","计算机科学与技术","人工智能","网络工程","数据科学与大数据技术","信息安全",
                    "物联网工程","电子信息工程","数学与应用数学","英语","音乐学","音乐表演","作曲与作曲技术理论","艺术设计"),
            IntStream.rangeClosed(1, 30).mapToObj(i -> String.format(java.util.Locale.ROOT,"%02d",i)).toList(), today);
    }

    public void checkCourse(String code, String term, String oldCode, String oldTerm) {
        if (!codes.contains(code) && !code.equals(oldCode)) throw ApiException.invalid("请从目录选择课程代码");
        if (!terms.contains(term) && !term.equals(oldTerm)) throw ApiException.invalid("请从目录选择开课学期");
    }
}
