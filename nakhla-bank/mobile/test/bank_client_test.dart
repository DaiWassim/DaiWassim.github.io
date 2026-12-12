import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:nakhla_mobile/bank_client.dart';

void main() {
  test('money is formatted from centimes', () {
    expect(formatMoney(16778400, 'DZD'), '167 784,00 DA');
    expect(formatMoney(-5, 'EUR'), '-0,05 €');
  });

  test('plain http is refused away from this machine', () {
    expect(() => BankClient(Uri.parse('http://bank.example/')), throwsArgumentError);
  });

  test('signs in and sends the cookie, origin and token back', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    final origin = 'http://127.0.0.1:${server.port}';
    String? logoutToken;

    server.listen((request) async {
      await utf8.decodeStream(request);
      final path = request.uri.path;
      final hasCookie = request.cookies.any((c) => c.name == 'sid' && c.value == 'abc');
      Object body = {'error': 'session'};
      var status = 401;
      if (path == '/api/login' && request.headers.value('origin') == origin) {
        body = {'ticket': 't1'};
        status = 200;
      } else if (path == '/api/login/verify') {
        request.response.cookies.add(Cookie('sid', 'abc'));
        body = {'csrf': 'token-1'};
        status = 200;
      } else if (path == '/api/me' && hasCookie) {
        body = {
          'accounts': [
            {'kind': 'current', 'currency': 'DZD', 'rib': '1', 'balance': 100}
          ]
        };
        status = 200;
      } else if (path == '/api/logout' && hasCookie) {
        logoutToken = request.headers.value('x-csrf-token');
        body = {'ok': true};
        status = 200;
      }
      request.response
        ..statusCode = status
        ..headers.contentType = ContentType.json
        ..write(jsonEncode(body));
      await request.response.close();
    });

    final client = BankClient(Uri.parse('$origin/'));
    await client.verify(await client.login('a', 'b'), '000000');
    expect((await client.accounts()).single.balance, 100);
    await client.logout();
    expect(logoutToken, 'token-1');
    await expectLater(client.accounts(), throwsA(isA<BankException>().having((e) => e.code, 'code', 'session')));
  });
}
