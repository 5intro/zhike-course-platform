package org.courseplatform.classroom.infrastructure;

import org.apache.poi.openxml4j.util.ZipSecureFile;
import org.apache.poi.ss.usermodel.*;
import org.courseplatform.classroom.domain.RosterParser;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.zip.ZipInputStream;

@Component
public class RosterFileReader {
    public RosterFileReader() { ZipSecureFile.setMinInflateRatio(0.01);ZipSecureFile.setMaxEntrySize(10L*1024*1024);ZipSecureFile.setMaxTextSize(1024*1024); }
    public List<RosterParser.Row> read(MultipartFile file) {
        if(file.isEmpty() || file.getSize()>5L*1024*1024) throw new ApiException(413,"TOO_LARGE","名单文件应为非空且不超过5MB");
        String name=file.getOriginalFilename()==null?"":file.getOriginalFilename().toLowerCase(Locale.ROOT);
        try {
            if(name.endsWith(".csv")) {
                String text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(file.getBytes())).toString();
                return RosterParser.validate(RosterParser.csv(text));
            }
            if(!name.endsWith(".xlsx")) throw ApiException.invalid("仅支持UTF-8 CSV和XLSX模板");
            checkArchive(file);
            try(var book=WorkbookFactory.create(file.getInputStream())) {
                if(book.getNumberOfSheets()!=1) throw ApiException.invalid("模板只允许一个工作表");
                var sheet=book.getSheetAt(0);if(sheet.getLastRowNum()>500) throw ApiException.invalid("名单不能超过500人");
                List<List<String>> cells=new ArrayList<>();
                for(int i=0;i<=sheet.getLastRowNum();i++) {
                    var row=sheet.getRow(i);if(row==null || row.getLastCellNum()>2) throw ApiException.invalid("第"+(i+1)+"行必须恰好两列");
                    List<String> values=new ArrayList<>();
                    for(int j=0;j<2;j++) {
                        var cell=row.getCell(j);if(cell==null) { values.add("");continue; }
                        if(cell.getCellType()!=CellType.STRING) throw ApiException.invalid("第"+(i+1)+"行必须使用文本单元格，避免丢失学号前导零；不接受公式");
                        values.add(cell.getStringCellValue());
                    }
                    cells.add(values);
                }
                return RosterParser.validate(cells);
            }
        } catch(ApiException e) { throw e; }
        catch(IOException | RuntimeException e) { throw ApiException.invalid("无法读取名单：请检查UTF-8编码、文本学号、表头和500行限制"); }
    }
    private void checkArchive(MultipartFile file) throws IOException {
        try(var zip=new ZipInputStream(file.getInputStream())) {
            int entries=0;long total=0;byte[] buffer=new byte[4096];
            while(zip.getNextEntry()!=null) {
                if(++entries>100) throw ApiException.invalid("工作簿结构过于复杂，请使用简单模板");
                int n;while((n=zip.read(buffer))!=-1) { total+=n;if(total>12L*1024*1024) throw ApiException.invalid("工作簿解压内容超过12MB"); }
            }
            if(entries==0) throw ApiException.invalid("不是有效的XLSX工作簿");
        }
    }
}
