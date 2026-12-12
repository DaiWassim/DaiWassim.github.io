import 'dart:convert';
import 'dart:io';

/// An error code sent by the server, for example `credentials` or `session`.
class BankException implements Exception {
  BankException(this.code);
  final String code;

  @override
  String toString() => 'BankException($code)';
}

class Account {
  Account(this.kind, this.currency, this.rib, this.balance);

  factory Account.fromJson(Map<String, dynamic> json) => Account(
        json['kind'] as String,
        json['currency'] as String,
        json['rib'] as String,
        json['balance'] as int,
      );

  final String kind;
  final String currency;
  final String rib;

  /// In centimes, so no amount is ever rounded.
  final int balance;
}

/// Formats centimes the French way: 16778400 DZD becomes "167 784,00 DA".
String formatMoney(int centimes, String currency) {
  final value = centimes.abs();
  final whole = (value ~/ 100).toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+$)'), (_) => ' ');
  final cents = (value % 100).toString().padLeft(2, '0');
  final sign = centimes < 0 ? '-' : '';
  return '$sign$whole,$cents ${currency == 'EUR' ? '€' : 'DA'}';
}

/// Talks to the Node server. The session cookie and token stay in memory only.
class BankClient {
  BankClient(this.base) {
    final local = base.host == 'localhost' || base.host == '127.0.0.1';
    if (base.scheme != 'https' && !(base.scheme == 'http' && local)) {
      throw ArgumentError('Use https. Plain http is only allowed for localhost.');
    }
  }

  final Uri base;
  final HttpClient _http = HttpClient()..connectionTimeout = const Duration(seconds: 10);
  Cookie? _session;
  String _csrf = '';

  Future<String> login(String username, String password) async {
    final data = await _call('login', {'username': username, 'password': password});
    return data['ticket'] as String;
  }

  Future<void> verify(String ticket, String code) async {
    await _call('login/verify', {'ticket': ticket, 'code': code});
  }

  Future<List<Account>> accounts() async {
    final data = await _call('me');
    return (data['accounts'] as List).map((a) => Account.fromJson(a as Map<String, dynamic>)).toList();
  }

  Future<void> logout() async {
    try {
      await _call('logout', {});
    } finally {
      _session = null;
      _csrf = '';
    }
  }

  Future<Map<String, dynamic>> _call(String path, [Map<String, Object>? body]) async {
    try {
      final request = await _http.openUrl(body == null ? 'GET' : 'POST', base.resolve('api/$path'));
      request.followRedirects = false;
      final session = _session;
      if (session != null) request.cookies.add(session);
      if (body != null) {
        request.headers.contentType = ContentType.json;
        request.headers.set('origin', base.origin);
        request.headers.set('x-csrf-token', _csrf);
        request.add(utf8.encode(jsonEncode(body)));
      }
      final response = await request.close().timeout(const Duration(seconds: 15));
      for (final cookie in response.cookies) {
        if (cookie.name == 'sid' || cookie.name == '__Host-sid') _session = cookie;
      }
      final data = jsonDecode(await utf8.decodeStream(response)) as Map<String, dynamic>;
      if (response.statusCode != 200) throw BankException(data['error'] as String? ?? 'server');
      _csrf = data['csrf'] as String? ?? _csrf;
      return data;
    } on BankException {
      rethrow;
    } catch (_) {
      throw BankException('network');
    }
  }
}
