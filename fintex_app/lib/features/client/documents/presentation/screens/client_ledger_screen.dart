import 'package:flutter/material.dart';
import '../../../../../localization.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';

/// One line of the client's account with FinTax.
class LedgerEntry {
  final String date;
  final String kind; // INVOICE | PAYMENT | MARKED_PAID | CREDITED | CANCELLED | OFFSET
  final String textDe;
  final String textEn;
  final String? note;
  final double debit;
  final double credit;
  final double balance;

  LedgerEntry({
    required this.date,
    required this.kind,
    required this.textDe,
    required this.textEn,
    this.note,
    required this.debit,
    required this.credit,
    required this.balance,
  });

  bool get isInvoice => kind == 'INVOICE';

  static double _num(dynamic v) => (v is num) ? v.toDouble() : double.tryParse('$v') ?? 0.0;

  factory LedgerEntry.fromJson(Map<String, dynamic> j) {
    final n = (j['note'] ?? '').toString().trim();
    return LedgerEntry(
      date: j['date']?.toString() ?? '',
      kind: j['kind']?.toString() ?? '',
      textDe: j['text_de']?.toString() ?? '',
      textEn: j['text_en']?.toString() ?? '',
      note: n.isEmpty ? null : n,
      debit: _num(j['debit']),
      credit: _num(j['credit']),
      balance: _num(j['balance']),
    );
  }
}

class ClientLedger {
  final double totalDebit;
  final double totalCredit;
  final double balance;
  final List<LedgerEntry> entries;

  ClientLedger({required this.totalDebit, required this.totalCredit, required this.balance, required this.entries});

  factory ClientLedger.fromJson(Map<String, dynamic> j) => ClientLedger(
        totalDebit: LedgerEntry._num(j['total_debit']),
        totalCredit: LedgerEntry._num(j['total_credit']),
        balance: LedgerEntry._num(j['balance']),
        entries: (j['entries'] as List<dynamic>? ?? [])
            .whereType<Map>()
            .map((e) => LedgerEntry.fromJson(Map<String, dynamic>.from(e)))
            .toList(),
      );
}

/// "My account": every invoice from FinTax and every payment, with the running balance.
class ClientLedgerScreen extends StatefulWidget {
  final UserModel user;
  const ClientLedgerScreen({super.key, required this.user});

  @override
  State<ClientLedgerScreen> createState() => _ClientLedgerScreenState();
}

class _ClientLedgerScreenState extends State<ClientLedgerScreen> {
  ClientLedger? _ledger;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final data = await ApiService.fetchLedger(clientId: widget.user.id);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (data == null) {
        _error = AppTranslations.currentLang == 'de'
            ? 'Kontoauszug konnte nicht geladen werden.'
            : 'Could not load your account.';
      } else {
        _ledger = ClientLedger.fromJson(data);
      }
    });
  }

  String _dmy(String iso) {
    final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(iso);
    return m == null ? iso : '${m.group(3)}.${m.group(2)}.${m.group(1)}';
  }

  String _eur(double v) => '${v.toStringAsFixed(2)} €';

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.background,
            elevation: 0,
            foregroundColor: AppColors.textPrimary,
            title: Text(
              isDe ? 'Mein Konto' : 'My account',
              style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 19),
            ),
          ),
          body: _loading && _ledger == null
              ? const Center(child: CircularProgressIndicator())
              : _error != null && _ledger == null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textSecondary)),
                            const SizedBox(height: 12),
                            ElevatedButton(onPressed: _load, child: Text(isDe ? 'Wiederholen' : 'Retry')),
                          ],
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: EdgeInsets.fromLTRB(16, 8, 16, 24 + MediaQuery.of(context).viewPadding.bottom),
                        children: [
                          _summaryCard(isDe),
                          const SizedBox(height: 18),
                          Text(
                            isDe ? 'Buchungen' : 'Entries',
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w900),
                          ),
                          const SizedBox(height: 10),
                          if (_ledger!.entries.isEmpty)
                            Padding(
                              padding: const EdgeInsets.all(24),
                              child: Text(
                                isDe ? 'Noch keine Rechnungen oder Zahlungen.' : 'No invoices or payments yet.',
                                textAlign: TextAlign.center,
                                style: const TextStyle(color: AppColors.textSecondary),
                              ),
                            )
                          else
                            // newest first on the phone
                            ..._ledger!.entries.reversed.map((e) => _entryTile(e, isDe)),
                        ],
                      ),
                    ),
        );
      },
    );
  }

  Widget _summaryCard(bool isDe) {
    final l = _ledger!;
    final open = l.balance > 0.004;
    final credit = l.balance < -0.004;
    final color = open ? const Color(0xFFEF4444) : const Color(0xFF10B981);
    final label = open
        ? (isDe ? 'Noch offen' : 'Still open')
        : credit
            ? (isDe ? 'Ihr Guthaben' : 'Your credit')
            : (isDe ? 'Alles bezahlt' : 'All paid');
    Widget col(String t, double v, Color c) => Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(t, style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5, fontWeight: FontWeight.w600)),
              const SizedBox(height: 3),
              Text(_eur(v), style: TextStyle(color: c, fontSize: 15, fontWeight: FontWeight.w900)),
            ],
          ),
        );
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(_eur(l.balance.abs()), style: TextStyle(color: color, fontSize: 30, fontWeight: FontWeight.w900)),
          const SizedBox(height: 14),
          Row(
            children: [
              col(isDe ? 'Berechnet' : 'Invoiced', l.totalDebit, AppColors.textPrimary),
              col(isDe ? 'Bezahlt' : 'Paid', l.totalCredit, const Color(0xFF10B981)),
            ],
          ),
        ],
      ),
    );
  }

  Widget _entryTile(LedgerEntry e, bool isDe) {
    final isInv = e.isInvoice;
    final amountColor = isInv ? AppColors.textPrimary : const Color(0xFF10B981);
    final amount = isInv ? '+ ${_eur(e.debit)}' : '− ${_eur(e.credit)}';
    final icon = isInv ? Icons.receipt_long_rounded : Icons.check_circle_rounded;
    final iconColor = isInv ? const Color(0xFF60A5FA) : const Color(0xFF10B981);
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: iconColor, size: 22),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  isDe ? e.textDe : e.textEn,
                  style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 3),
                Text(
                  e.note != null ? '${_dmy(e.date)} · ${e.note}' : _dmy(e.date),
                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(amount, style: TextStyle(color: amountColor, fontSize: 14, fontWeight: FontWeight.w900)),
              const SizedBox(height: 3),
              Text(
                '${isDe ? 'Saldo' : 'Balance'} ${_eur(e.balance)}',
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 11),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
