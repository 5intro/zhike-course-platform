package org.courseplatform.identity.infrastructure;

import org.courseplatform.platform.web.ApiResponse;
import org.courseplatform.platform.web.Errors;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import tools.jackson.databind.ObjectMapper;
import java.util.Map;
import java.time.Clock;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.authentication.AuthenticationServiceException;

@Configuration @EnableMethodSecurity
public class SecurityConfiguration {
    @Bean PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(10); }
    @Bean UserDetailsService userDetailsService(UserMapper users) {
        return name -> { var row = users.byLogin(name); if (row == null) throw new UsernameNotFoundException("Invalid credentials"); return SessionUser.from(row); };
    }
    @Bean SecurityFilterChain security(HttpSecurity http, UserMapper users, ObjectMapper json, Clock clock) throws Exception {
        http.csrf(csrf -> csrf.csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/api/v1/auth/csrf", "/api/v1/auth/login", "/api/v1/teacher-registrations", "/api/v1/health").permitAll()
                .requestMatchers("/api/v1/admin/**").hasRole("ADMIN").anyRequest().authenticated())
            .requestCache(cache -> cache.disable())
            .exceptionHandling(errors -> errors
                .authenticationEntryPoint((req, res, ex) -> Errors.write(res, json, 401, "UNAUTHENTICATED", "请先登录"))
                .accessDeniedHandler((req, res, ex) -> Errors.write(res, json, 403, "FORBIDDEN", "请求无权执行或安全令牌已过期，请刷新")))
            .formLogin(login -> login.loginProcessingUrl("/api/v1/auth/login")
                .successHandler((req, res, auth) -> { res.setContentType("application/json;charset=UTF-8"); res.getWriter().write(json.writeValueAsString(ApiResponse.of(Map.of("authenticated", true)))); })
                .failureHandler((req, res, ex) -> {
                    if (ex instanceof AuthenticationServiceException) Errors.write(res, json, 503, "AUTH_UNAVAILABLE", "认证服务暂时不可用，请稍后重试");
                    else Errors.write(res, json, 401, "LOGIN_FAILED", "账号、密码或审核状态不正确");
                }))
            .logout(logout -> logout.logoutUrl("/api/v1/auth/logout").invalidateHttpSession(true).deleteCookies("JSESSIONID")
                .logoutSuccessHandler((req, res, auth) -> { res.setContentType("application/json;charset=UTF-8"); res.getWriter().write(json.writeValueAsString(ApiResponse.of(Map.of("authenticated", false)))); }))
            .addFilterBefore(new SessionGuard(users, json), AuthorizationFilter.class)
            .addFilterBefore(new AuthRateLimit(json, clock), UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }
}
