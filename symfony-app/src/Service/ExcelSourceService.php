<?php
declare(strict_types=1);

namespace App\Service;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

class ExcelSourceService
{
    private const REMOTE_TTL = 300;

    public function __construct(
        #[Autowire('%kernel.project_dir%')]
        private readonly string $projectDir,
    ) {}

    public function resolve(): array
    {
        $url   = $_ENV['BUDGET_FILE_URL']  ?? getenv('BUDGET_FILE_URL')  ?: null;
        $path  = $_ENV['BUDGET_FILE_PATH'] ?? getenv('BUDGET_FILE_PATH') ?: null;
        $token = $_ENV['BUDGET_FILE_TOKEN'] ?? getenv('BUDGET_FILE_TOKEN') ?: null;

        if ($url) {
            return ['type' => 'url', 'url' => $url, 'token' => $token, 'label' => "Distant ($url)"];
        }
        if ($path && file_exists($path)) {
            return ['type' => 'local', 'path' => $path, 'label' => "Local ($path)"];
        }

        $local = $this->findLocalDataFile();
        if ($local) {
            return ['type' => 'local', 'path' => $local, 'label' => 'Local (' . basename($local) . ')'];
        }

        throw new \RuntimeException('Aucune source Excel disponible. Configurez BUDGET_FILE_URL, BUDGET_FILE_PATH, ou placez un .xlsx dans /data.');
    }

    private function findLocalDataFile(): ?string
    {
        $dataDir = $this->projectDir . '/../data';
        if (!is_dir($dataDir)) return null;

        $files = glob($dataDir . '/*.xlsx') ?: [];
        if (empty($files)) return null;

        usort($files, fn($a, $b) => filemtime($b) - filemtime($a));
        return $files[0];
    }

    public function probeVersion(array $source): ?string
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

    /**
     * Returns [$localFilePath, $fetchMs, $fileUpdatedAt, $allSheetNames, $isTempFile]
     */
    public function load(array $source): array
    {
        $t0 = microtime(true);

        if ($source['type'] === 'local') {
            $path      = $source['path'];
            $fetchMs   = (int)round((microtime(true) - $t0) * 1000);
            $mtime     = filemtime($path);
            $updatedAt = $mtime ? date('c', $mtime) : null;
            $sheets    = $this->readSheetNames($path);
            return [$path, $fetchMs, $updatedAt, $sheets, false];
        }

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

        $fetchMs     = (int)round((microtime(true) - $t0) * 1000);
        $respHeaders = $http_response_header ?? [];
        $updatedAt   = null;
        foreach ($respHeaders as $h) {
            if (stripos($h, 'Last-Modified:') === 0) {
                $updatedAt = date('c', strtotime(substr($h, 15)));
                break;
            }
        }

        $sheets = $this->readSheetNames($tmp);
        return [$tmp, $fetchMs, $updatedAt, $sheets, true];
    }

    private function readSheetNames(string $path): array
    {
        $zip = new \ZipArchive();
        if ($zip->open($path) !== true) return [];
        $xml = $zip->getFromName('xl/workbook.xml') ?: '';
        $zip->close();

        if ($xml === '') return [];

        preg_match_all('/<sheet\s[^>]*name="([^"]+)"/', $xml, $m);
        return $m[1] ?? [];
    }
}
