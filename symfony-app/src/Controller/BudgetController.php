<?php
declare(strict_types=1);

namespace App\Controller;

use App\Service\BudgetCacheService;
use App\Service\ExcelParserService;
use App\Service\ExcelSourceService;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

class BudgetController extends AbstractController
{
    public function __construct(
        private readonly ExcelSourceService $sourceService,
        private readonly ExcelParserService $parserService,
        private readonly BudgetCacheService $cacheService,
    ) {}

    #[Route('/', name: 'budget_index')]
    public function index(): Response
    {
        // TODO: SSO OAuth2 — check DTSI credentials before serving the page
        return $this->render('budget/index.html.twig');
    }

    #[Route('/api/budget', name: 'budget_api', methods: ['GET'])]
    public function api(): JsonResponse
    {
        $t0 = microtime(true);

        try {
            $source  = $this->sourceService->resolve();
            $version = $this->sourceService->probeVersion($source);

            if ($version !== null) {
                $cached = $this->cacheService->get($version);
                if ($cached !== null) {
                    return $this->json(array_merge($cached, ['cached' => true]));
                }
            }

            [$filePath, $fetchMs, $fileUpdatedAt, $allSheetNames, $isTempFile] = $this->sourceService->load($source);

            try {
                $data = $this->parserService->aggregate($filePath, $allSheetNames);
            } finally {
                if ($isTempFile && file_exists($filePath)) {
                    @unlink($filePath);
                }
            }

            $payload = array_merge($data, [
                'meta' => [
                    'source'        => $source['label'],
                    'fetchMs'       => $fetchMs,
                    'fileUpdatedAt' => $fileUpdatedAt,
                    'generatedAt'   => (new \DateTimeImmutable())->format('c'),
                    'totalMs'       => (int)round((microtime(true) - $t0) * 1000),
                ],
                'cached' => false,
            ]);

            if ($version !== null) {
                $this->cacheService->set($version, $payload);
            }

            return $this->json($payload);
        } catch (\Throwable $e) {
            return $this->json(['error' => $e->getMessage()], Response::HTTP_INTERNAL_SERVER_ERROR);
        }
    }
}
