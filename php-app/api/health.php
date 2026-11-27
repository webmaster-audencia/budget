<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');

require_once dirname(__DIR__) . '/vendor/autoload.php';

use Budget\Source;

try {
    Source::loadEnv();
    $source = Source::resolve();
    $label  = $source['label'];
} catch (Throwable) {
    $label = 'aucune source disponible';
}

echo json_encode([
    'ok'     => true,
    'time'   => (new DateTimeImmutable())->format('c'),
    'source' => $label,
], JSON_UNESCAPED_UNICODE);
