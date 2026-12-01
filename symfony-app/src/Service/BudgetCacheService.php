<?php
declare(strict_types=1);

namespace App\Service;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

class BudgetCacheService
{
    public function __construct(
        #[Autowire('%kernel.project_dir%/var/budget_cache.json')]
        private readonly string $path,
    ) {}

    public function get(string $version): ?array
    {
        if (!file_exists($this->path)) return null;

        $raw = @file_get_contents($this->path);
        if ($raw === false) return null;

        $data = @json_decode($raw, true);
        if (!is_array($data)) return null;

        return ($data['version'] ?? null) === $version ? ($data['payload'] ?? null) : null;
    }

    public function set(string $version, array $payload): void
    {
        $data = json_encode(['version' => $version, 'payload' => $payload], JSON_UNESCAPED_UNICODE | JSON_PARTIAL_OUTPUT_ON_ERROR);
        if ($data === false) return;

        $fp = @fopen($this->path, 'c+');
        if (!$fp) return;
        if (flock($fp, LOCK_EX)) {
            ftruncate($fp, 0);
            rewind($fp);
            fwrite($fp, $data);
            fflush($fp);
            flock($fp, LOCK_UN);
        }
        fclose($fp);
    }
}
