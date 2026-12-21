package pl.journal;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.Semaphore;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/photo")
class PhotoController {
    private final UsageLimits limits;
    private final PhotoService service;
    private final Semaphore slots = new Semaphore(2);

    PhotoController(UsageLimits limits, PhotoService service) {
        this.limits = limits;
        this.service = service;
    }

    record Photo(@NotBlank @Size(max = 2000000) String image, @NotNull @AssertTrue Boolean consent) {
    }

    @GetMapping
    Map<String, Boolean> config() {
        return Map.of("enabled", service.enabled() && limits.enabled());
    }

    @PostMapping
    @BotCheck("photo")
    PhotoService.Meal analyze(@SessionAttribute long owner, @RequestBody @Valid Photo photo) {
        if (!service.enabled() || !limits.enabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        if (!slots.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        try {
            String image = sanitize(photo.image());
            limits.photo(owner);
            return service.analyze(image);
        } finally {
            slots.release();
        }
    }

    static String sanitize(String data) {
        var reader = ImageIO.getImageReadersByFormatName("JPEG").next();
        var writer = ImageIO.getImageWritersByFormatName("JPEG").next();
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(Base64.getDecoder().decode(data)));
                var bytes = new ByteArrayOutputStream();
                var output = new MemoryCacheImageOutputStream(bytes)) {
            reader.setInput(input, true, true);
            int width = reader.getWidth(0);
            int height = reader.getHeight(0);
            if (width < 1 || height < 1 || width > 1280 || height > 1280) {
                throw new IllegalArgumentException();
            }
            var clean = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            var graphics = clean.createGraphics();
            try {
                graphics.drawImage(reader.read(0), 0, 0, null);
            } finally {
                graphics.dispose();
            }
            writer.setOutput(output);
            writer.write(clean);
            output.flush();
            return Base64.getEncoder().encodeToString(bytes.toByteArray());
        } catch (IOException | RuntimeException error) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        } finally {
            reader.dispose();
            writer.dispose();
        }
    }
}
