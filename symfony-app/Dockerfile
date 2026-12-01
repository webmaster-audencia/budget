FROM dunglas/frankenphp:latest-php8.4

WORKDIR /app

# Install system deps
RUN apt-get update && apt-get install -y --no-install-recommends \
    libzip-dev zip unzip git \
    && docker-php-ext-install zip intl \
    && rm -rf /var/lib/apt/lists/*

# Install Composer
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

# Copy app
COPY . .

# Install PHP dependencies (no dev)
RUN composer install --no-dev --optimize-autoloader --no-interaction

# Build Tailwind CSS
RUN php bin/console tailwind:build --minify

# Warm up cache
RUN APP_ENV=prod php bin/console cache:warmup

# Ensure var/ is writable
RUN mkdir -p var && chmod -R 777 var

EXPOSE 80

CMD ["frankenphp", "run", "--config", "Caddyfile"]
