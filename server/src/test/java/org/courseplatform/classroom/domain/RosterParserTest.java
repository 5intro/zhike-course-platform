package org.courseplatform.classroom.domain;

import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class RosterParserTest {
    @Test void preservesLeadingZerosAndBom() {
        var rows=RosterParser.validate(RosterParser.csv("\uFEFF学号,姓名\r\n001001,张同学\r\n"));
        assertEquals("001001",rows.getFirst().studentNo());assertEquals("",rows.getFirst().error());
    }
    @Test void quotedCommasAndEscapedQuotesAreOneCell() {
        var rows=RosterParser.csv("学号,姓名\n001,\"李,\"\"同学\"\"\"\n");
        assertEquals(List.of("001","李,\"同学\""),rows.get(1));
    }
    @Test void duplicateStudentIsAnErrorNotAnotherAccount() {
        var rows=RosterParser.validate(RosterParser.csv("学号,姓名\n001,A\n001,A\n"));
        assertTrue(rows.get(1).error().contains("重复"));
    }
    @Test void rejectsBrokenQuotesAndHeaders() {
        assertThrows(IllegalArgumentException.class,()->RosterParser.csv("学号,姓名\n001,\"abc"));
        assertThrows(IllegalArgumentException.class,()->RosterParser.csv("学号,姓名\n001,\"abc\"oops"));
        assertThrows(IllegalArgumentException.class,()->RosterParser.validate(RosterParser.csv("姓名,学号\na,001")));
    }
    @Test void emptyRosterAndMoreThan500StudentsAreRejected() {
        assertThrows(IllegalArgumentException.class,()->RosterParser.validate(RosterParser.csv("学号,姓名\n")));
        var csv=new StringBuilder("学号,姓名\n");for(int i=0;i<501;i++) csv.append(i).append(",同学\n");
        assertThrows(IllegalArgumentException.class,()->RosterParser.validate(RosterParser.csv(csv.toString())));
    }
    @Test void controlCharactersAndMissingNamesAreErrors() {
        var rows=RosterParser.validate(RosterParser.csv("学号,姓名\n001,\n002,\"A\nB\""));
        assertFalse(rows.get(0).error().isEmpty());assertFalse(rows.get(1).error().isEmpty());
    }
}
