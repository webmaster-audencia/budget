<?php
declare(strict_types=1);

namespace Budget;

use Normalizer;
use OpenSpout\Reader\XLSX\Reader;

class ExcelParser
{
    private const AUTHORIZED_SERVICES = [
        'Social Media',
        'Webmarketing',
        'Relations Presse',
        'Audiovisuel',
        'Event',
        'Marketing France',
        'Marketing International',
        'Marketing Entreprise',
        'Com et Marketing transverse',
        'Com institutionnelle',
    ];

    private const SERVICE_ALIASES = [
        'events'           => 'Event',
        'evenement'        => 'Event',
        'evenementiel'     => 'Event',
        'presse'           => 'Relations Presse',
        'relations presse' => 'Relations Presse',
        'social media'     => 'Social Media',
        'socialmedia'      => 'Social Media',
        'reseaux sociaux'  => 'Social Media',
        'webmarketing'     => 'Webmarketing',
        'web marketing'    => 'Webmarketing',
    ];

    private const FALLBACK_FORECAST_COL = 18; // col S, 0-based (S = 19th col = index 18)
    private const FORECAST_HEADER       = 'FORECAST AU 2 JUIN - VIRGINIE';
    private const MAX_HEADER_ROWS       = 6;

    private array $serviceLookup;

    public function __construct()
    {
        $this->serviceLookup = [];
        foreach (self::AUTHORIZED_SERVICES as $name) {
            $this->serviceLookup[$this->normalize($name)] = $name;
        }
        foreach (self::SERVICE_ALIASES as $alias => $canonical) {
            $this->serviceLookup[$this->normalize($alias)] = $canonical;
        }
    }

    // ── Normalisation ────────────────────────────────────────────────────────

    public function normalize(string $s): string
    {
        $s = Normalizer::normalize($s, Normalizer::FORM_D);
        $s = (string)preg_replace('/\p{M}/u', '', $s);
        $s = (string)preg_replace('/\s+/', ' ', $s);
        return strtolower(trim($s));
    }

    private function matchService(mixed $raw): ?string
    {
        if (!is_string($raw) || $raw === '') return null;
        return $this->serviceLookup[$this->normalize($raw)] ?? null;
    }

    private function isTotalLabel(mixed $s): bool
    {
        if (!is_string($s)) return false;
        $n = $this->normalize($s);
        return in_array($n, ['total general', 'grand total', 'total', 'sous-total', 'sous total', 'subtotal'], true)
            || str_starts_with($n, 'total ')
            || str_ends_with($n, ' total');
    }

    // ── Row/cell helpers ─────────────────────────────────────────────────────

    private function rowToValues(array $cells): array
    {
        $values = [];
        foreach ($cells as $i => $cell) {
            $v = $cell->getValue();
            if ($v instanceof \DateTimeImmutable) $v = $v->format('Y-m-d');
            $values[$i] = $v;
        }
        return $values;
    }

    private function getVal(array $values, int $colIdx): mixed
    {
        return $colIdx >= 0 ? ($values[$colIdx] ?? null) : null;
    }

    private function toNumber(mixed $v): ?float
    {
        if (is_int($v) || is_float($v)) {
            return is_finite((float)$v) ? (float)$v : null;
        }
        if (is_string($v)) {
            $c = str_replace([' ', "\u{00A0}", '€'], '', $v);
            $c = (string)preg_replace('/\.(?=\d{3}(\D|$))/', '', $c);
            $c = str_replace(',', '.', $c);
            if ($c === '' || $c === '-') return 0.0;
            if (is_numeric($c)) return (float)$c;
        }
        return null;
    }

    private function colLetter(int $zeroBasedCol): string
    {
        $col = $zeroBasedCol + 1;
        $letters = '';
        while ($col > 0) {
            $col--;
            $letters = chr(65 + $col % 26) . $letters;
            $col = intdiv($col, 26);
        }
        return $letters;
    }

    private function detailLabel(string $partie, string $ensemble): string
    {
        $p = trim($partie);
        $e = trim($ensemble);
        if ($p && $e) return "$p — $e";
        return $p ?: ($e ?: 'Non renseigné');
    }

    // ── Column resolution ─────────────────────────────────────────────────────

    /**
     * @param  array<int, array>           $headerRowCells  rowNum → values[]
     * @param  array<string, callable>     $matchers
     * @return array{0: array<string,int>, 1: array<string,string|null>, 2: int}
     */
    private function resolveColumnsFromCells(array $headerRowCells, array $matchers): array
    {
        $keys            = array_keys($matchers);
        $cols            = [];
        $headerRowByKey  = [];

        foreach ($headerRowCells as $rowNum => $cells) {
            $values = $this->rowToValues($cells);
            foreach ($values as $colIdx => $raw) {
                if ($raw === null) continue;
                $norm = $this->normalize((string)$raw);
                if ($norm === '') continue;
                foreach ($keys as $key) {
                    if (isset($cols[$key])) continue;
                    if ($matchers[$key]($norm, (string)$raw)) {
                        $cols[$key]           = $colIdx;
                        $headerRowByKey[$key] = $rowNum;
                    }
                }
            }
        }

        $letters   = [];
        foreach ($keys as $k) {
            $letters[$k] = isset($cols[$k]) ? $this->colLetter($cols[$k]) : null;
        }
        $headerRow = !empty($headerRowByKey) ? max(array_values($headerRowByKey)) : 1;

        return [$cols, $letters, $headerRow];
    }

    // ── CONSO extraction ──────────────────────────────────────────────────────

    private function extractConso(string $filePath, array &$warnings, array &$stats): array
    {
        $groups    = [];
        $byService = [];

        $matchers = [
            'serviceSvc'  => fn($n) => $n === 'service',
            'servicePole' => fn($n) => $n === 'pole',
            'partie'      => fn($n) => $n === 'partie',
            'ensemble'    => fn($n) => $n === 'ensemble',
            'consomme'    => fn($n) => $n === 'consomme',
            'fleche'      => fn($n) => $n === 'fleche',
        ];

        $reader = new Reader();
        $reader->open($filePath);

        $sheetFound = false;

        foreach ($reader->getSheetIterator() as $sheet) {
            if ($sheet->getName() !== 'CONSO') continue;
            $sheetFound = true;

            $headerRowCells = [];
            $cols           = null;
            $letters        = [];
            $headerRow      = 1;
            $rowNum         = 0;
            $serviceCol     = -1;
            $unknown        = [];
            $parsed         = 0;
            $kept           = 0;
            $nonNumeric     = 0;

            foreach ($sheet->getRowIterator() as $row) {
                $rowNum++;
                $cells = $row->getCells();

                // Buffer header rows
                if ($rowNum <= self::MAX_HEADER_ROWS) {
                    $headerRowCells[$rowNum] = $cells;
                    if ($rowNum === self::MAX_HEADER_ROWS) {
                        [$cols, $letters, $headerRow] = $this->resolveColumnsFromCells($headerRowCells, $matchers);
                        $serviceCol = $cols['serviceSvc'] ?? $cols['servicePole'] ?? -1;
                        // Process any buffered rows that fall after the header row
                        foreach ($headerRowCells as $hr => $hCells) {
                            if ($hr <= $headerRow) continue;
                            $values = $this->rowToValues($hCells);
                            $this->processConsoRow($values, $serviceCol, $cols, $groups, $byService, $unknown, $parsed, $kept, $nonNumeric);
                        }
                    }
                    continue;
                }

                if ($cols === null || $rowNum <= $headerRow) continue;

                $values = $this->rowToValues($cells);
                $this->processConsoRow($values, $serviceCol, $cols, $groups, $byService, $unknown, $parsed, $kept, $nonNumeric);
            }

            // Stats and warnings
            $stats['consoColumns'] = [
                'service'  => $letters['serviceSvc'] ?? $letters['servicePole'] ?? null,
                'partie'   => $letters['partie']    ?? null,
                'ensemble' => $letters['ensemble']  ?? null,
                'consomme' => $letters['consomme']  ?? null,
                'fleche'   => $letters['fleche']    ?? null,
            ];
            if ($serviceCol < 0) {
                $warnings[] = 'Onglet CONSO : colonne service introuvable.';
            }
            foreach (['consomme', 'fleche'] as $k) {
                if (!isset($cols[$k])) $warnings[] = "Onglet CONSO : colonne « $k » introuvable.";
            }
            if (!empty($unknown)) {
                $list = implode(', ', array_slice(array_keys($unknown), 0, 12));
                $warnings[] = sprintf('Onglet CONSO : %d valeur(s) de service hors liste blanche — %s%s.',
                    count($unknown), $list, count($unknown) > 12 ? '…' : '');
            }
            if ($nonNumeric > 0) {
                $warnings[] = "Onglet CONSO : $nonNumeric valeur(s) non numérique(s) traitées comme 0.";
            }
            $stats['consoRowsParsed'] = $parsed;
            $stats['consoRowsKept']   = $kept;
            break;
        }

        $reader->close();

        if (!$sheetFound) {
            $warnings[] = "Onglet « CONSO » introuvable.";
            $stats['consoRowsParsed'] = 0;
            $stats['consoRowsKept']   = 0;
        }

        return ['groups' => $groups, 'byService' => $byService, 'sheetName' => $sheetFound ? 'CONSO' : null];
    }

    private function processConsoRow(
        array $values, int $serviceCol, array $cols,
        array &$groups, array &$byService, array &$unknown,
        int &$parsed, int &$kept, int &$nonNumeric
    ): void {
        if ($serviceCol < 0) return;

        $serviceRaw = $this->getVal($values, $serviceCol);
        if (!is_string($serviceRaw) || trim($serviceRaw) === '') return;
        if ($this->isTotalLabel($serviceRaw)) return;
        $parsed++;

        $service = $this->matchService($serviceRaw);
        if (!$service) { $unknown[trim($serviceRaw)] = true; return; }

        $partieStr   = is_string($p = $this->getVal($values, $cols['partie']   ?? -1)) ? trim($p) : '';
        $ensembleStr = is_string($e = $this->getVal($values, $cols['ensemble'] ?? -1)) ? trim($e) : '';

        $cRaw    = $this->getVal($values, $cols['consomme'] ?? -1);
        $fRaw    = $this->getVal($values, $cols['fleche']   ?? -1);
        $consomme = $this->toNumber($cRaw);
        $fleche   = $this->toNumber($fRaw);
        if ($consomme === null) { if ($cRaw !== null && trim((string)$cRaw) !== '') $nonNumeric++; $consomme = 0.0; }
        if ($fleche   === null) { if ($fRaw !== null && trim((string)$fRaw) !== '') $nonNumeric++; $fleche   = 0.0; }

        $key = "$service||$partieStr||$ensembleStr";
        if (!isset($groups[$key])) {
            $groups[$key] = ['service' => $service, 'partie' => $partieStr, 'ensemble' => $ensembleStr,
                'detailLabel' => $this->detailLabel($partieStr, $ensembleStr),
                'consomme' => 0.0, 'fleche' => 0.0, 'sourceRows' => 0];
        }
        $groups[$key]['consomme']    += $consomme;
        $groups[$key]['fleche']      += $fleche;
        $groups[$key]['sourceRows']++;

        $byService[$service] ??= ['consomme' => 0.0, 'fleche' => 0.0];
        $byService[$service]['consomme'] += $consomme;
        $byService[$service]['fleche']   += $fleche;
        $kept++;
    }

    // ── BUDGET extraction ─────────────────────────────────────────────────────

    private function extractBudget(string $filePath, array &$warnings, array &$stats): array
    {
        $groups     = [];
        $byService  = [];
        $sampleRows = [];
        $forecastNorm = $this->normalize(self::FORECAST_HEADER);

        $matchers = [
            'serviceSvc'  => fn($n) => $n === 'service',
            'servicePole' => fn($n) => $n === 'pole',
            'partie'      => fn($n) => $n === 'partie',
            'ensemble'    => fn($n) => $n === 'ensemble',
            'forecast'    => fn($n) => $n === $forecastNorm,
        ];

        $reader = new Reader();
        $reader->open($filePath);

        $sheetFound = false;

        foreach ($reader->getSheetIterator() as $sheet) {
            if ($sheet->getName() !== 'BUDGET') continue;
            $sheetFound = true;

            $headerRowCells    = [];
            $cols              = null;
            $letters           = [];
            $headerRow         = 1;
            $rowNum            = 0;
            $serviceCol        = -1;
            $forecastCol       = self::FALLBACK_FORECAST_COL;
            $forecastByHeader  = false;
            $forecastSource    = 'fallbackS';
            $unknown           = [];
            $parsed            = 0;
            $kept              = 0;
            $nonNumeric        = 0;
            $budgetSeen        = 0;

            foreach ($sheet->getRowIterator() as $row) {
                $rowNum++;
                $cells = $row->getCells();

                if ($rowNum <= self::MAX_HEADER_ROWS) {
                    $headerRowCells[$rowNum] = $cells;
                    if ($rowNum === self::MAX_HEADER_ROWS) {
                        [$cols, $letters, $headerRow] = $this->resolveColumnsFromCells($headerRowCells, $matchers);
                        $serviceCol      = $cols['serviceSvc'] ?? $cols['servicePole'] ?? -1;
                        $forecastByHeader = isset($cols['forecast']);
                        $forecastCol     = $forecastByHeader ? $cols['forecast'] : self::FALLBACK_FORECAST_COL;
                        $forecastSource  = $forecastByHeader ? 'header' : 'fallbackS';

                        foreach ($headerRowCells as $hr => $hCells) {
                            if ($hr <= $headerRow) continue;
                            $values = $this->rowToValues($hCells);
                            $this->processBudgetRow($values, $serviceCol, $forecastCol, $cols, $groups, $byService, $sampleRows, $unknown, $parsed, $kept, $nonNumeric, $budgetSeen);
                        }
                    }
                    continue;
                }

                if ($cols === null || $rowNum <= $headerRow) continue;

                $values = $this->rowToValues($cells);
                $this->processBudgetRow($values, $serviceCol, $forecastCol, $cols, $groups, $byService, $sampleRows, $unknown, $parsed, $kept, $nonNumeric, $budgetSeen);
            }

            $forecastLetter = $this->colLetter($forecastCol);
            $stats['budgetColumns'] = [
                'service'           => $letters['serviceSvc'] ?? $letters['servicePole'] ?? null,
                'partie'            => $letters['partie']    ?? null,
                'ensemble'          => $letters['ensemble']  ?? null,
                'budgetDedie'       => $forecastLetter,
                'budgetDedieSource' => $forecastSource,
            ];

            if (!$forecastByHeader) {
                $warnings[] = "Onglet BUDGET : en-tête « " . self::FORECAST_HEADER . " » introuvable. Repli sur colonne S ($forecastLetter).";
            }
            if ($serviceCol < 0) {
                $warnings[] = 'Onglet BUDGET : colonne service introuvable. Budget dédié non rattaché.';
            }
            if (!empty($unknown)) {
                $list = implode(', ', array_slice(array_keys($unknown), 0, 12));
                $warnings[] = sprintf('Onglet BUDGET : %d valeur(s) de service hors liste blanche — %s%s.',
                    count($unknown), $list, count($unknown) > 12 ? '…' : '');
            }
            if ($nonNumeric > 0) {
                $warnings[] = "Onglet BUDGET : $nonNumeric valeur(s) non numérique(s) traitées comme 0.";
            }
            if ($kept > 0 && $budgetSeen === 0) {
                $warnings[] = "Onglet BUDGET : aucune valeur de budget dédié trouvée dans la colonne $forecastLetter.";
            }
            $stats['budgetRowsParsed']         = $parsed;
            $stats['budgetRowsKept']           = $kept;
            $stats['budgetDedieRowsWithValue'] = $budgetSeen;
            break;
        }

        $reader->close();

        if (!$sheetFound) {
            $warnings[] = "Onglet « BUDGET » introuvable : budget dédié = 0 partout.";
            $stats['budgetRowsParsed']         = 0;
            $stats['budgetRowsKept']           = 0;
            $stats['budgetDedieRowsWithValue'] = 0;
        }

        return ['groups' => $groups, 'byService' => $byService, 'sampleRows' => $sampleRows, 'sheetName' => $sheetFound ? 'BUDGET' : null];
    }

    private function processBudgetRow(
        array $values, int $serviceCol, int $forecastCol, array $cols,
        array &$groups, array &$byService, array &$sampleRows,
        array &$unknown, int &$parsed, int &$kept, int &$nonNumeric, int &$budgetSeen
    ): void {
        if ($serviceCol < 0) return;

        $serviceRaw = $this->getVal($values, $serviceCol);
        if (!is_string($serviceRaw) || trim($serviceRaw) === '') return;
        if ($this->isTotalLabel($serviceRaw)) return;
        $parsed++;

        $service = $this->matchService($serviceRaw);
        if (!$service) { $unknown[trim($serviceRaw)] = true; return; }

        $partieStr   = is_string($p = $this->getVal($values, $cols['partie']   ?? -1)) ? trim($p) : '';
        $ensembleStr = is_string($e = $this->getVal($values, $cols['ensemble'] ?? -1)) ? trim($e) : '';

        $bRaw        = $this->getVal($values, $forecastCol);
        $budgetDedie = $this->toNumber($bRaw);
        if ($budgetDedie === null) {
            if ($bRaw !== null && trim((string)$bRaw) !== '') $nonNumeric++;
            $budgetDedie = 0.0;
        } elseif ($budgetDedie != 0) {
            $budgetSeen++;
        }

        $key = "$service||$partieStr||$ensembleStr";
        $groups[$key] ??= ['service' => $service, 'partie' => $partieStr, 'ensemble' => $ensembleStr,
            'detailLabel' => $this->detailLabel($partieStr, $ensembleStr), 'budgetDedie' => 0.0];
        $groups[$key]['budgetDedie'] += $budgetDedie;
        $byService[$service] = ($byService[$service] ?? 0.0) + $budgetDedie;

        if (count($sampleRows) < 5 && $budgetDedie != 0) {
            $sampleRows[] = ['service' => $service, 'partie' => $partieStr,
                'ensemble' => $ensembleStr, 'budgetDedie' => $budgetDedie];
        }
        $kept++;
    }

    // ── Aggregation ───────────────────────────────────────────────────────────

    public function aggregate(string $filePath, array $allSheetNames): array
    {
        $warnings = [];
        $stats    = [];
        $t0       = microtime(true);

        $consoData  = $this->extractConso($filePath, $warnings, $stats);
        $budgetData = $this->extractBudget($filePath, $warnings, $stats);

        $conso  = $consoData;
        $budget = $budgetData;

        // Services in CONSO or BUDGET, in whitelist order
        $present      = array_unique(array_merge(array_keys($conso['byService']), array_keys($budget['byService'])));
        $serviceNames = array_values(array_filter(self::AUTHORIZED_SERVICES, fn($s) => in_array($s, $present, true)));

        // Union of detail keys from both sheets
        $allKeys         = array_unique(array_merge(array_keys($conso['groups']), array_keys($budget['groups'])));
        $detailsByService = [];

        foreach ($allKeys as $key) {
            $cg = $conso['groups'][$key]  ?? null;
            $bg = $budget['groups'][$key] ?? null;
            $base        = $cg ?? $bg;
            $budgetDedie = $bg ? (float)$bg['budgetDedie'] : 0.0;
            $consomme    = $cg ? (float)$cg['consomme']   : 0.0;
            $fleche      = $cg ? (float)$cg['fleche']     : 0.0;

            $detail = [
                'service'        => $base['service'],
                'partie'         => $base['partie'],
                'ensemble'       => $base['ensemble'],
                'detailLabel'    => $base['detailLabel'],
                'budgetDedie'    => $budgetDedie,
                'consomme'       => $consomme,
                'fleche'         => $fleche,
                'sourceRows'     => $cg ? (int)$cg['sourceRows'] : 0,
                'resteADepenser' => $budgetDedie - $consomme - $fleche,
            ];

            $svc = $base['service'];
            $detailsByService[$svc][] = $detail;
        }

        foreach ($detailsByService as &$lines) {
            usort($lines, fn($a, $b) => strcmp($a['detailLabel'], $b['detailLabel']));
        }
        unset($lines);

        // Service totals
        $services = [];
        foreach ($serviceNames as $name) {
            $lignes      = $detailsByService[$name] ?? [];
            $budgetDedie = array_sum(array_column($lignes, 'budgetDedie'));
            $consomme    = array_sum(array_column($lignes, 'consomme'));
            $fleche      = array_sum(array_column($lignes, 'fleche'));
            $reste       = $budgetDedie - $consomme - $fleche;
            $avancement  = $budgetDedie > 0 ? ($consomme + $fleche) / $budgetDedie : null;

            if ($budgetDedie == 0 && ($consomme > 0 || $fleche > 0)) {
                $warnings[] = "Service « $name » : consommé/fléché sans budget dédié — avancement non calculable.";
            }

            $services[] = [
                'service'        => $name,
                'budgetDedie'    => $budgetDedie,
                'consomme'       => $consomme,
                'fleche'         => $fleche,
                'resteADepenser' => $reste,
                'avancement'     => $avancement,
                'isOverBudget'   => $reste < 0,
                'lignesDetail'   => array_values($lignes),
            ];
        }

        // Global totals
        $gBudget = array_sum(array_column($services, 'budgetDedie'));
        $gConso  = array_sum(array_column($services, 'consomme'));
        $gFleche = array_sum(array_column($services, 'fleche'));
        $gReste  = $gBudget - $gConso - $gFleche;

        $global = [
            'budgetDedie'         => $gBudget,
            'consomme'            => $gConso,
            'fleche'              => $gFleche,
            'resteADepenser'      => $gReste,
            'avancement'          => $gBudget > 0 ? ($gConso + $gFleche) / $gBudget : null,
            'isOverBudget'        => $gReste < 0,
            'totalBudgetDedie'    => $gBudget,
            'totalConsomme'       => $gConso,
            'totalFleche'         => $gFleche,
            'totalResteADepenser' => $gReste,
        ];

        if (empty($services)) {
            $warnings[] = 'Aucun service autorisé détecté dans CONSO/BUDGET. Vérifiez la source Excel et la liste blanche.';
        }

        $sheetsUsed = array_values(array_filter([$conso['sheetName'], $budget['sheetName']]));
        $stats['sheetsUsed']             = $sheetsUsed;
        $stats['sheetsIgnored']          = array_values(array_diff($allSheetNames, $sheetsUsed));
        $stats['servicesDetected']       = count($services);
        $stats['aggregationMs']          = (int)round((microtime(true) - $t0) * 1000);
        $stats['budgetDedieSampleRows']  = $budget['sampleRows'];

        return ['global' => $global, 'services' => $services, 'warnings' => $warnings, 'stats' => $stats];
    }

    public function getAuthorizedServices(): array
    {
        return self::AUTHORIZED_SERVICES;
    }
}
