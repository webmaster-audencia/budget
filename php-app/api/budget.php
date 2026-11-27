<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

require_once dirname(__DIR__) . '/vendor/autoload.php';

use Budget\Source;
use Budget\ExcelParser;
use Budget\Cache;

try {
    $source = Source::resolve();
    $version = Source::probeVersion($source);

    $cache = new Cache(dirname(__DIR__) . '/cache/budget.json');
    $cached = $version ? $cache->get($version) : null;

    if ($cached !== null) {
        echo json_encode(array_merge($cached, ['cacheUsed' => true]), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    [$filePath, $fetchMs, $fileUpdatedAt, $allSheetNames, $isTempFile] = Source::load($source);

    $parser = new ExcelParser();
    $result = $parser->aggregate($filePath, $allSheetNames);
    if ($isTempFile && file_exists($filePath)) @unlink($filePath);

    // Log summary
    $st = $result['stats'];
    $bSrc = ($st['budgetColumns']['budgetDedieSource'] ?? '') === 'header'
        ? "header col {$st['budgetColumns']['budgetDedie']}"
        : "repli colonne S";
    error_log(sprintf(
        '[budget] Excel lu en %dms — CONSO %d/%d lignes — BUDGET %d/%d lignes — budget dédié : %s — %d services — agrégation %dms',
        $fetchMs,
        $st['consoRowsKept'] ?? 0, $st['consoRowsParsed'] ?? 0,
        $st['budgetRowsKept'] ?? 0, $st['budgetRowsParsed'] ?? 0,
        $bSrc,
        $st['servicesDetected'] ?? 0,
        $st['aggregationMs'] ?? 0
    ));

    $payload = [
        'source'       => $source['label'],
        'fileUpdatedAt'=> $fileUpdatedAt,
        'generatedAt'  => (new DateTimeImmutable())->format('c'),
        'global'       => $result['global'],
        'services'     => $result['services'],
        'warnings'     => $result['warnings'],
        'stats'        => $result['stats'],
        'cacheUsed'    => false,
    ];

    if ($version) $cache->set($version, $payload);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

} catch (Throwable $e) {
    $msg = $e->getMessage();
    $status = str_contains($msg, 'Aucune source') ? 404 : 500;
    http_response_code($status);
    echo json_encode(['error' => 'EXTRACTION_ERROR', 'message' => $msg], JSON_UNESCAPED_UNICODE);
}
