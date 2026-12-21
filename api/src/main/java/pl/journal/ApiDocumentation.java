package pl.journal;

import org.springdoc.core.customizers.OperationCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;

@Configuration
class ApiDocumentation {
    @Bean
    OperationCustomizer sessionParameters() {
        return (operation, method) -> {
            if (operation.getParameters() != null) {
                operation.getParameters().removeIf(parameter -> "owner".equals(parameter.getName()));
            }
            BotCheck check = method.getMethodAnnotation(BotCheck.class);
            if (check != null) {
                operation.setDescription("Complete CAPTCHA for " + check.value() + " in this session before submitting.");
                for (String name : new String[] { "X-Captcha-Id", "X-Captcha-Response" }) {
                    operation.addParametersItem(new io.swagger.v3.oas.models.parameters.HeaderParameter()
                            .name(name).required(true).schema(new io.swagger.v3.oas.models.media.StringSchema()));
                }
            }
            return operation;
        };
    }

    @Bean
    OpenAPI documentation() {
        return new OpenAPI().info(new Info().title("Fitness-Tech").version("1.0.0")
                .description("Sign in in a separate tab on this origin. Use Authorize and enter 1 for X-Journal before writing."))
                .addServersItem(new Server().url("/"))
                .components(new Components().addSecuritySchemes("Journal", new SecurityScheme()
                        .type(SecurityScheme.Type.APIKEY).in(SecurityScheme.In.HEADER).name("X-Journal")))
                .addSecurityItem(new SecurityRequirement().addList("Journal"));
    }
}
