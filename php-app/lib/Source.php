<?php
declare(strict_types=1);

namespace Budget;

class Source
{
    private const REMOTE_TTL = 300; // 5 minutes

    // ── Env loader ───────────────────────────────────────────────────────────
    public static function loadEnv(): void
    {
        $envFile = dirname(__DIR__, 2) . '/.env';
        if (!file_exists($envFile)) return;
        foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
            $line = trim($line);
            if ($line === '' || str_starts_with($line, '#')) continue;
            if (str_contains($line, '=')) {
                [$k, $v] = explode('=', $line, 2);
                $k = trim($k);
                $v = trim($v, " \t\"'");
                if (!getenv($k)) putenv("$k=$v");
            }
        }
    }

    // ── Source resolution ────────────────────────────────────────────────────
    public static function resolve(): array
    {
        self::loadEnv();

        $url   = getenv('BUDGET_FILE_URL') ?: null;
        $path  = getenv('BUDGET_FILE_PATH') ?: null;
        $token = getenv('BUDGET_FILE_TOKEN') ?: null;

        if ($url) {
            return ['type' => 'url', 'url' => $url, 'token' => $token, 'label' => "Distant ($url)"];
        }
        if ($path && file_exists($path)) {
            return ['type' => 'local', 'path' => $path, 'label' => "Local ($path)"];
        }

        $local = self::findLocalDataFile();
        if ($local) {
            return ['type' => 'local', 'path' => $local, 'label' => 'Local (' . basename($local) . ')'];
        }

        throw new \RuntimeException('Aucune source Excel disponible. Configurez BUDGET_FILE_URL, BUDGET_FILE_PATH, ou placez un .xlsx dans /data.', 0);
    }

    private static function findLocalDataFile(): ?string
    {
        $dataDir = dirname(__DIR__, 2) . '/data';
        if (!is_dir($dataDir)) return null;

        $files = glob($dataDir . '/*.xlsx') ?: [];
        if (empty($files)) return null;

        usort($files, fn($a, $b) => filemtime($b) - filemtime($a));
        return $files[0];
    }

    // ── Version probe (without loading the file) ─────────────────────────────
    public static function probeVersion(array $source): ?string
    {
        if ($source['type'] === 'local') {
            $stat = @stat($source['path']);
            if (!$stat) return null;
            return $stat['mtime'] . ':' . $stat['size'];
        }

        $ctx = stream_context_create([
            'http' => [
                'method'  => 'HEAD',
                'header'  => $source['token'] ? "Authorization: Bearer {$source['token']}\r\n" : '',
                'timeout' => 5,
            ],
            'ssl' => ['cafile' => '/root/.ccr/ca-bundle.crt'],
        ]);
        $headers = @get_headers($source['url'], true, $ctx);
        if ($headers) {
            $etag = $headers['ETag'] ?? $headers['etag'] ?? null;
            if ($etag) return 'etag:' . $etag;
            $lm = $headers['Last-Modified'] ?? $headers['last-modified'] ?? null;
            if ($lm) return 'lm:' . $lm;
        }
        return 'ttl:' . floor(time() / self::REMOTE_TTL);
    }

    // ── Load file ─────────────────────────────────────────────────────────────
    /**
     * Returns [$localFilePath, $fetchMs, $fileUpdatedAt, $allSheetNames, $isTempFile]
     */
    public static function load(array $source): array
    {
        $t0 = microtime(true);

        if ($source['type'] === 'local') {
            $path     = $source['path'];
            $fetchMs  = (int)round((microtime(true) - $t0) * 1000);
            $mtime    = filemtime($path);
            $updatedAt = $mtime ? date('c', $mtime) : null;
            $sheets   = self::readSheetNames($path);
            return [$path, $fetchMs, $updatedAt, $sheets, false];
        }

        // Remote: download to temp file
        $opts = [
            'http' => [
                'method'  => 'GET',
                'header'  => $source['token'] ? "Authorization: Bearer {$source['token']}\r\n" : '',
                'timeout' => 60,
            ],
            'ssl' => ['cafile' => '/root/.ccr/ca-bundle.crt'],
        ];
        $ctx  = stream_context_create($opts);
        $data = @file_get_contents($source['url'], false, $ctx);
        if ($data === false) {
            throw new \RuntimeException("Impossible de télécharger le fichier depuis {$source['url']}.");
        }
        $tmp = tempnam(sys_get_temp_dir(), 'budget_') . '.xlsx';
        file_put_contents($tmp, $data);

        $fetchMs = (int)round((microtime(true) - $t0) * 1000);
        $respHeaders = $http_response_header ?? [];
        $updatedAt = null;
        foreach ($respHeaders as $h) {
            if (stripos($h, 'Last-Modified:') === 0) {
                $updatedAt = date('c', strtotime(substr($h, 15)));
                break;
            }
        }

        $sheets = self::readSheetNames($tmp);
        return [$tmp, $fetchMs, $updatedAt, $sheets, true];
    }

    // ── Read sheet names from workbook.xml (fast, no full parse) ─────────────
    private static function readSheetNames(string $path): array
    {
        $zip = new \ZipArchive();
        if ($zip->open($path) !== true) return [];
        $xml = $zip->getFromName('xl/workbook.xml') ?: '';
        $zip->close();

        if ($xml === '') return [];

        // Extract name attributes from <sheet> elements
        preg_match_all('/<sheet\s[^>]*name="([^"]+)"/', $xml, $m);
        return $m[1] ?? [];
    }
}
