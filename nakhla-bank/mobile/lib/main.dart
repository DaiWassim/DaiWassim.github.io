import 'package:flutter/material.dart';

import 'bank_client.dart';

const serverUrl = String.fromEnvironment('NAKHLA_URL', defaultValue: 'http://localhost:3000/');
const shutter = Color(0xFF114A7A);

const messages = {
  'credentials': 'Identifiant ou mot de passe incorrect.',
  'code': 'Ce code n’est pas valide. Attendez le code suivant.',
  'locked': 'Trop d’essais. Réessayez plus tard.',
  'session': 'Votre session a expiré. Reconnectez-vous.',
  'network': 'Connexion au serveur impossible.',
};

const accountNames = {'current': 'Compte courant', 'savings': 'Compte épargne', 'fx': 'Compte devise'};

void main() => runApp(NakhlaApp(client: BankClient(Uri.parse(serverUrl))));

class NakhlaApp extends StatelessWidget {
  const NakhlaApp({super.key, required this.client});
  final BankClient client;

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Nakhla Bank',
        theme: ThemeData(colorSchemeSeed: shutter, useMaterial3: true),
        home: SignInScreen(client: client),
      );
}

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key, required this.client});
  final BankClient client;

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final username = TextEditingController();
  final password = TextEditingController();
  final code = TextEditingController();
  String? ticket;
  String? error;
  bool busy = false;

  @override
  void dispose() {
    username.dispose();
    password.dispose();
    code.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final pending = ticket;
      if (pending == null) {
        final next = await widget.client.login(username.text, password.text);
        password.clear();
        if (mounted) setState(() => ticket = next);
      } else {
        await widget.client.verify(pending, code.text);
        code.clear();
        if (!mounted) return;
        setState(() => ticket = null);
        await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AccountsScreen(client: widget.client)));
      }
    } on BankException catch (e) {
      if (mounted) {
        setState(() {
          error = messages[e.code] ?? 'L’opération n’a pas abouti.';
          if (e.code == 'session') ticket = null;
        });
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Nakhla Bank')),
        body: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const Text('Banque fictive, argent fictif.'),
            const SizedBox(height: 16),
            if (ticket == null) ...[
              TextField(controller: username, autocorrect: false, decoration: const InputDecoration(labelText: 'Identifiant')),
              TextField(controller: password, obscureText: true, decoration: const InputDecoration(labelText: 'Mot de passe')),
            ] else
              TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, decoration: const InputDecoration(labelText: 'Code à 6 chiffres')),
            const SizedBox(height: 16),
            if (error != null) Text(error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            FilledButton(onPressed: busy ? null : submit, child: Text(ticket == null ? 'Continuer' : 'Confirmer')),
          ],
        ),
      );
}

class AccountsScreen extends StatefulWidget {
  const AccountsScreen({super.key, required this.client});
  final BankClient client;

  @override
  State<AccountsScreen> createState() => _AccountsScreenState();
}

class _AccountsScreenState extends State<AccountsScreen> {
  late Future<List<Account>> accounts = widget.client.accounts();

  Future<void> signOut() async {
    try {
      await widget.client.logout();
    } on BankException {
      // The session is already gone; leaving the screen is still right.
    }
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) signOut();
        },
        child: Scaffold(
          appBar: AppBar(
            title: const Text('Comptes'),
            actions: [TextButton(onPressed: signOut, child: const Text('Se déconnecter'))],
          ),
          body: FutureBuilder<List<Account>>(
            future: accounts,
            builder: (context, snapshot) {
              if (snapshot.hasError) return const Center(child: Text('Session terminée. Reconnectez-vous.'));
              if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
              return RefreshIndicator(
                onRefresh: () async {
                  final next = widget.client.accounts();
                  setState(() {
                    accounts = next;
                  });
                  await next;
                },
                child: ListView(
                  children: [
                    for (final a in snapshot.data!)
                      ListTile(
                        title: Text(accountNames[a.kind] ?? a.kind),
                        subtitle: Text(a.rib),
                        trailing: Text(formatMoney(a.balance, a.currency), style: Theme.of(context).textTheme.titleMedium),
                      ),
                  ],
                ),
              );
            },
          ),
        ),
      );
}
