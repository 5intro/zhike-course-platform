package org.courseplatform.classroom.domain;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

/** Fixed two-column CSV. Parsing is independent of HTTP, the database and account creation. */
public final class RosterParser {
    private RosterParser() {}
    public record Row(int rowNo,String studentNo,String displayName,String error) {}
    public static List<List<String>> csv(String source) {
        if(source.startsWith("\uFEFF")) source=source.substring(1);
        List<List<String>> rows=new ArrayList<>();List<String> row=new ArrayList<>();StringBuilder cell=new StringBuilder();
        boolean quoted=false,closed=false;
        for(int i=0;i<source.length();i++) {
            char c=source.charAt(i);
            if(quoted) {
                if(c=='"') { if(i+1<source.length() && source.charAt(i+1)=='"') { cell.append('"');i++; } else { quoted=false;closed=true; } }
                else cell.append(c);
            } else if(c=='"') {
                if(cell.length()!=0 || closed) throw new IllegalArgumentException("CSV引号格式错误"); quoted=true;
            } else if(c==',' || c=='\n' || c=='\r') {
                row.add(cell.toString());cell.setLength(0);closed=false;
                if(c!=',') { rows.add(List.copyOf(row));row.clear();if(c=='\r' && i+1<source.length() && source.charAt(i+1)=='\n') i++; }
            } else { if(closed) throw new IllegalArgumentException("闭合引号之后只能出现分隔符");cell.append(c); }
            if(cell.length()>300 || row.size()>2 || rows.size()>501) throw new IllegalArgumentException("名单超过500行、两列或单元格长度上限");
        }
        if(quoted) throw new IllegalArgumentException("CSV引号未闭合");
        if(!row.isEmpty() || cell.length()>0 || closed) { row.add(cell.toString());rows.add(row); }
        return rows;
    }
    public static List<Row> validate(List<List<String>> cells) {
        if(cells.isEmpty() || !cells.getFirst().equals(List.of("学号","姓名"))) throw new IllegalArgumentException("表头必须严格为：学号、姓名");
        if(cells.size()<2 || cells.size()>501) throw new IllegalArgumentException("名单应为1至500名学生");
        List<Row> result=new ArrayList<>();var seen=new HashSet<String>();
        for(int i=1;i<cells.size();i++) {
            var line=cells.get(i);String number=line.isEmpty()?"":line.get(0).strip();String name=line.size()<2?"":line.get(1).strip();
            List<String> errors=new ArrayList<>();
            if(line.size()!=2) errors.add("每行必须恰好两列");
            if(!number.matches("[A-Za-z0-9_-]{1,40}")) errors.add("学号应为1至40位字母、数字、下划线或短横线");
            if(name.isBlank() || name.length()>80 || name.chars().anyMatch(Character::isISOControl)) errors.add("姓名为空、过长或包含控制字符");
            if(!seen.add(number)) errors.add("文件内学号重复");
            result.add(new Row(i+1,number.length()>40?number.substring(0,40):number,name.length()>80?name.substring(0,80):name,String.join("；",errors)));
        }
        return result;
    }
}
