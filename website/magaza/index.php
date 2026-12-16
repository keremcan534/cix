<?php
// SimilarClub web mağazası at similarclub.online/magaza (docs/WEB_MAGAZA.md › Adres in the app's repository).
//
// This file and the .htaccess next to it are the whole bridge: .htaccess hands every request under /magaza to this
// file, which passes it on as it is to the store on our server (https://130-61-230-94.sslip.io/magaza/...) and sends
// the answer back as it is: its status, cookies, redirects and security headers. For the browser everything stays on
// similarclub.online, so the store's sign-in cookie, its Content-Security-Policy and its origin check work as on any
// page of the site (iPhone Safari included).
//
// Nothing to fill in, no password: the store's server is public. Only what the store needs passes: GET, HEAD and POST
// up to 64 KB, a few request headers and the store's own cookies (sc_*), and the buyer's address in X-Forwarded-For,
// which the store's server believes only from this server (its Caddyfile, trusted_proxies).
//
// Works on PHP 7.0 and later, with the curl extension (on by default at GoDaddy).

declare(strict_types=1);

// A PHP notice printed into a page would break its headers: errors go to the error log only.
ini_set('display_errors', '0');

const STORE_SERVER = 'https://130-61-230-94.sslip.io';
const SITE_HOST = 'similarclub.online';
const ROOT = '/magaza';
const MAX_BODY = 65536;

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper((string) $_SERVER['REQUEST_METHOD']) : 'GET';
$host = strtolower(isset($_SERVER['HTTP_HOST']) ? (string) $_SERVER['HTTP_HOST'] : '');
$uri = isset($_SERVER['REQUEST_URI']) ? (string) $_SERVER['REQUEST_URI'] : ROOT . '/';
$q = strpos($uri, '?');
$path = $q === false ? $uri : substr($uri, 0, $q);
$query = $q === false ? '' : substr($uri, $q);
$isApi = strpos($path, ROOT . '/api/') === 0;

/** An answer of our own (the store's server isn't reached): a short page, or JSON for the store's buttons. */
function fail(int $status, string $text, bool $isApi)
{
    http_response_code($status);
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    if ($isApi) {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => $text], JSON_UNESCAPED_UNICODE);
    } else {
        header('Content-Type: text/html; charset=utf-8');
        echo '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
            . '<title>SimilarClub jeton mağazası</title><meta name="robots" content="noindex"></head>'
            . '<body style="background:#140A22;color:#F4EEFF;font:16px/1.5 system-ui,sans-serif;padding:48px 24px;text-align:center">'
            . '<p>' . htmlspecialchars($text, ENT_QUOTES, 'UTF-8') . '</p>'
            . '<p><a style="color:#E8C46A" href="' . ROOT . '/">Mağazayı yeniden aç</a> · <a style="color:#E8C46A" href="/">Ana sayfa</a></p>'
            . '</body></html>';
    }
    exit;
}

// On this computer only (a test with php -S): the store's server named by STORE_UPSTREAM, plain http allowed.
$local = (bool) preg_match('/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/', $host);
$upstream = STORE_SERVER;
if ($local && getenv('STORE_UPSTREAM')) {
    $upstream = rtrim((string) getenv('STORE_UPSTREAM'), '/');
}

// https://similarclub.online only, as the rest of the site (the site's own .htaccess rules don't reach this folder,
// which has its own): www. and plain http go there first. 302, so a browser keeps no memory of it.
$https = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
    || (isset($_SERVER['SERVER_PORT']) && (string) $_SERVER['SERVER_PORT'] === '443')
    || (isset($_SERVER['REQUEST_SCHEME']) && strtolower((string) $_SERVER['REQUEST_SCHEME']) === 'https')
    || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string) $_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https');
if (!$local && ($host !== SITE_HOST || !$https)) {
    header('Location: https://' . SITE_HOST . $uri, true, 302);
    header('Cache-Control: no-store');
    exit;
}

// Only the store's own addresses, written plainly: no ../, no encoded slash or dot, no double slash.
if ($path !== ROOT && strpos($path, ROOT . '/') !== 0) {
    fail(404, 'Sayfa bulunamadı.', $isApi);
}
if (preg_match('~/\.\.?(/|$)|%2e|%2f|%5c|\\\\|//~i', $path) || preg_match('/[\x00-\x20\x7f]/', $uri)) {
    fail(400, 'Geçersiz adres.', $isApi);
}
if ($method !== 'GET' && $method !== 'HEAD' && $method !== 'POST') {
    header('Allow: GET, HEAD, POST');
    fail(405, 'Bu istek desteklenmiyor.', $isApi);
}

$body = '';
if ($method === 'POST') {
    if (isset($_SERVER['CONTENT_LENGTH']) && (int) $_SERVER['CONTENT_LENGTH'] > MAX_BODY) {
        fail(413, 'İstek çok büyük.', $isApi);
    }
    $body = (string) file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
    if (strlen($body) > MAX_BODY) {
        fail(413, 'İstek çok büyük.', $isApi);
    }
}

// What the store reads of the browser's request; nothing else goes on (no other cookie of the site, no Authorization).
$pass = [
    'HTTP_ACCEPT' => 'Accept',
    'HTTP_ACCEPT_LANGUAGE' => 'Accept-Language',
    'CONTENT_TYPE' => 'Content-Type',
    'HTTP_ORIGIN' => 'Origin',
    'HTTP_USER_AGENT' => 'User-Agent',
    'HTTP_X_STORE_REQUEST' => 'X-Store-Request',
    'HTTP_SEC_FETCH_SITE' => 'Sec-Fetch-Site',
    'HTTP_SEC_FETCH_MODE' => 'Sec-Fetch-Mode',
    'HTTP_SEC_FETCH_DEST' => 'Sec-Fetch-Dest',
    'HTTP_IF_NONE_MATCH' => 'If-None-Match',
    'HTTP_IF_MODIFIED_SINCE' => 'If-Modified-Since',
];
$headers = [];
foreach ($pass as $key => $name) {
    if (isset($_SERVER[$key]) && $_SERVER[$key] !== '') {
        $headers[] = $name . ': ' . substr(str_replace(["\r", "\n"], '', (string) $_SERVER[$key]), 0, 1024);
    }
}
$jar = [];
foreach (explode(';', isset($_SERVER['HTTP_COOKIE']) ? (string) $_SERVER['HTTP_COOKIE'] : '') as $part) {
    $part = trim($part);
    if (preg_match('/^sc_[a-z]{1,16}=[A-Za-z0-9_-]{0,200}$/', $part)) {
        $jar[] = $part;
    }
}
if ($jar) {
    $headers[] = 'Cookie: ' . implode('; ', $jar);
}
$client = isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '';
if (filter_var($client, FILTER_VALIDATE_IP)) {
    $headers[] = 'X-Forwarded-For: ' . $client;
}
$headers[] = 'X-Forwarded-Proto: ' . ($https ? 'https' : 'http');
$headers[] = 'X-Store-Proxy: 1';
$headers[] = 'Expect:';

if (!function_exists('curl_init')) {
    fail(502, 'Mağazaya şu an ulaşılamıyor. Birkaç dakika sonra tekrar dene.', $isApi);
}
$status = 0;
$got = [];
$ch = curl_init($upstream . $path . $query);
curl_setopt_array($ch, [
    CURLOPT_HTTPHEADER => $headers,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 30,
    CURLOPT_ENCODING => '',
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_SSL_VERIFYHOST => 2,
    CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
    CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$status, &$got) {
        $len = strlen($line);
        $line = rtrim($line, "\r\n");
        if (preg_match('~^HTTP/\S+\s+(\d{3})~', $line, $m)) {
            // A new answer (after a 100 Continue, say): only the last one counts.
            $status = (int) $m[1];
            $got = [];
        } elseif (($i = strpos($line, ':')) !== false) {
            $got[] = [strtolower(trim(substr($line, 0, $i))), trim(substr($line, $i + 1))];
        }
        return $len;
    },
]);
if ($method === 'POST') {
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
} elseif ($method === 'HEAD') {
    curl_setopt($ch, CURLOPT_NOBODY, true);
}
$answer = curl_exec($ch);
$error = curl_error($ch);
unset($ch);
if ($answer === false || $status < 100) {
    error_log('magaza proxy: ' . $error);
    fail(502, 'Mağazaya şu an ulaşılamıyor. Birkaç dakika sonra tekrar dene.', $isApi);
}

// The store's answer as it is: these headers (Set-Cookie may come more than once), its status and its body.
$keep = [
    'content-type' => 'Content-Type',
    'set-cookie' => 'Set-Cookie',
    'location' => 'Location',
    'cache-control' => 'Cache-Control',
    'expires' => 'Expires',
    'etag' => 'ETag',
    'last-modified' => 'Last-Modified',
    'vary' => 'Vary',
    'retry-after' => 'Retry-After',
    'content-security-policy' => 'Content-Security-Policy',
    'x-frame-options' => 'X-Frame-Options',
    'x-content-type-options' => 'X-Content-Type-Options',
    'referrer-policy' => 'Referrer-Policy',
    'permissions-policy' => 'Permissions-Policy',
    'cross-origin-opener-policy' => 'Cross-Origin-Opener-Policy',
    'cross-origin-resource-policy' => 'Cross-Origin-Resource-Policy',
];
if (function_exists('header_remove')) {
    header_remove('X-Powered-By');
}
http_response_code($status);
foreach ($got as $h) {
    if (isset($keep[$h[0]])) {
        header($keep[$h[0]] . ': ' . $h[1], $h[0] !== 'set-cookie');
    }
}
if ($method !== 'HEAD' && is_string($answer)) {
    echo $answer;
}
