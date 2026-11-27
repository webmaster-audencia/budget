<?php
declare(strict_types=1);

namespace Budget;

class Cache
{
    public function __construct(private readonly string $path) {}

    public function get(string $version): ?array
    {
        if (!file_exists($this->path)) return null;
        $raw = @file_get_contents($this->path);
        if ($raw === false) return null;
        $data = json_decode($raw, true);
        if (!is_array($data) || ($data['version'] ?? null) !== $version) return null;
        return $data['payload'] ?? null;
    }

    public function set(string $version, array $payload): void
    {
        $dir = dirname($this->path);
        if (!is_dir($dir)) mkdir($dir, 0750, true);
        file_put_contents($this->path, json_encode(['version' => $version, 'payload' => $payload]), LOCK_EX);
    }
}
