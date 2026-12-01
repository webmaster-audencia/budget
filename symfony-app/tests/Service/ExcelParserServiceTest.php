<?php
declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\ExcelParserService;
use PHPUnit\Framework\TestCase;

class ExcelParserServiceTest extends TestCase
{
    private ExcelParserService $parser;

    protected function setUp(): void
    {
        $this->parser = new ExcelParserService();
    }

    public function testNormalizeStripsAccents(): void
    {
        $this->assertSame('evenement', $this->parser->normalize('Évènement'));
        $this->assertSame('social media', $this->parser->normalize('Social Média'));
    }

    public function testNormalizeCollapsesWhitespace(): void
    {
        $this->assertSame('social media', $this->parser->normalize('  Social   Media  '));
    }

    public function testGetAuthorizedServicesReturnsAll(): void
    {
        $services = $this->parser->getAuthorizedServices();
        $this->assertContains('Social Media', $services);
        $this->assertContains('Event', $services);
        $this->assertCount(10, $services);
    }
}
