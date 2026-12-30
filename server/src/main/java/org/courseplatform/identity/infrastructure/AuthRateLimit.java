package org.courseplatform.identity.infrastructure;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.courseplatform.platform.web.Errors;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.Clock;
import java.util.HashMap;
import java.util.Map;

public class AuthRateLimit extends OncePerRequestFilter {
    private final ObjectMapper json;private final Clock clock;
    private long minute=-1;private final Map<String,Integer> counts=new HashMap<>();
    public AuthRateLimit(ObjectMapper json,Clock clock) { this.json=json;this.clock=clock; }
    private synchronized boolean allow(String key,int limit) {
        long now=clock.instant().getEpochSecond()/60;
        if(now!=minute) { counts.clear();minute=now; }
        if(!counts.containsKey(key) && counts.size()>=512) return false;
        int count=counts.getOrDefault(key,0);if(count>=limit) return false;
        counts.put(key,count+1);return true;
    }
    @Override protected void doFilterInternal(HttpServletRequest req,HttpServletResponse res,FilterChain chain) throws ServletException,IOException {
        String path=req.getRequestURI();boolean register=path.equals("/api/v1/teacher-registrations");
        if(req.getMethod().equals("POST") && (register || path.equals("/api/v1/auth/login"))) {
            if(req.getContentLengthLong()>16*1024) { Errors.write(res,json,413,"TOO_LARGE","登录或注册请求过大");return; }
            if(!allow(path+":"+req.getRemoteAddr(),register?3:10)) { res.setHeader("Retry-After","60");Errors.write(res,json,429,"AUTH_RATE_LIMIT","操作过于频繁，请一分钟后重试");return; }
        }
        chain.doFilter(req,res);
    }
}
