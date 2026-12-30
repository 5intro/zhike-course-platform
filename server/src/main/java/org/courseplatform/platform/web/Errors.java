package org.courseplatform.platform.web;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.ConstraintViolationException;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.springframework.dao.DataAccessResourceFailureException;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

@RestControllerAdvice
public class Errors {
    public record ErrorBody(String code, String message, Map<String, String> fieldErrors, String requestId) {}
    public static ErrorBody body(String code, String message) { return new ErrorBody(code, message, Map.of(), MDC.get("requestId")); }
    public static void write(HttpServletResponse res, ObjectMapper json, int status, String code, String message) throws IOException {
        res.setStatus(status); res.setContentType("application/json;charset=UTF-8");
        res.getWriter().write(json.writeValueAsString(body(code, message)));
    }
    @ExceptionHandler(ApiException.class) ResponseEntity<ErrorBody> domain(ApiException e) { return ResponseEntity.status(e.status).body(body(e.code, e.getMessage())); }
    @ExceptionHandler(MethodArgumentNotValidException.class) ResponseEntity<ErrorBody> validation(MethodArgumentNotValidException e) {
        Map<String, String> fields = new LinkedHashMap<>();
        e.getBindingResult().getFieldErrors().forEach(f -> fields.putIfAbsent(f.getField(), f.getDefaultMessage()));
        return ResponseEntity.badRequest().body(new ErrorBody("INVALID_INPUT", "请检查填写内容", fields, MDC.get("requestId")));
    }
    @ExceptionHandler({ConstraintViolationException.class, HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class, ServletRequestBindingException.class, MultipartException.class})
    ResponseEntity<ErrorBody> bad(Exception e) { return ResponseEntity.badRequest().body(body("INVALID_INPUT", "请求格式不正确")); }
    @ExceptionHandler(DataIntegrityViolationException.class) ResponseEntity<ErrorBody> duplicate(Exception e) {
        return ResponseEntity.status(409).body(body("DATA_CONFLICT", "记录重复或仍被关联，请刷新后重试"));
    }
    @ExceptionHandler(AccessDeniedException.class) ResponseEntity<ErrorBody> denied(Exception e) { return ResponseEntity.status(403).body(body("FORBIDDEN", "没有此操作权限")); }
    @ExceptionHandler(MaxUploadSizeExceededException.class) ResponseEntity<ErrorBody> large(Exception e) { return ResponseEntity.status(413).body(body("TOO_LARGE", "上传文件超过5MB")); }
    @ExceptionHandler(HttpRequestMethodNotSupportedException.class) ResponseEntity<ErrorBody> method(Exception e) { return ResponseEntity.status(405).body(body("METHOD_NOT_ALLOWED", "请求方法不支持")); }
    @ExceptionHandler(HttpMediaTypeNotSupportedException.class) ResponseEntity<ErrorBody> media(Exception e) { return ResponseEntity.status(415).body(body("UNSUPPORTED_MEDIA_TYPE", "请求内容类型不支持")); }
    @ExceptionHandler(NoResourceFoundException.class) ResponseEntity<ErrorBody> missing(Exception e) { return ResponseEntity.status(404).body(body("NOT_FOUND", "接口不存在")); }
    @ExceptionHandler(DataAccessResourceFailureException.class) ResponseEntity<ErrorBody> unavailable(Exception e) { return ResponseEntity.status(503).body(body("DATABASE_UNAVAILABLE", "数据库暂时不可用，请稍后重试")); }
    @ExceptionHandler(Exception.class) ResponseEntity<ErrorBody> unexpected(Exception e) {
        LoggerFactory.getLogger(Errors.class).error("Request failed [{}]", MDC.get("requestId"), e);
        return ResponseEntity.internalServerError().body(body("INTERNAL_ERROR", "服务暂时异常，请提供请求编号以便排查"));
    }
}
