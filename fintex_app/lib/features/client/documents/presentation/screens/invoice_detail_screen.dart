import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:open_filex/open_filex.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/fintax_invoice_model.dart';
import '../../../../../services/api_service.dart';

class InvoiceDetailScreen extends StatefulWidget {
  final UserModel user;
  final FinTaxInvoice invoice;

  const InvoiceDetailScreen({
    super.key,
    required this.user,
    required this.invoice,
  });

  @override
  State<InvoiceDetailScreen> createState() => _InvoiceDetailScreenState();
}

class _InvoiceDetailScreenState extends State<InvoiceDetailScreen> {
  late FinTaxInvoice _invoice;
  bool _isDownloading = false;
  /// something changed here (e.g. payment reported) -> the list reloads on return
  bool _changed = false;

  // Fields read from the invoice file (OCR / PDF text) by the server
  Map<String, dynamic>? _ocr;
  bool _ocrLoading = true;

  @override
  void initState() {
    super.initState();
    _invoice = widget.invoice;
    _readInvoice();
  }

  Future<void> _readInvoice() async {
    setState(() => _ocrLoading = true);
    final fields = await ApiService.readFinTaxInvoice(_invoice.id);
    if (!mounted) return;
    setState(() {
      _ocr = fields;
      _ocrLoading = false;
    });
  }

  String? _ocrStr(String key) {
    final v = _ocr?[key];
    if (v == null) return null;
    final s = v.toString().trim();
    return s.isEmpty ? null : s;
  }

  /// Rows read from the invoice file (OCR / PDF text), shown inside the white detail card.
  /// Amount and dates are already in the card (from FinTax), so only the extra details are added.
  List<Widget> _ocrRows(bool isDe) {
    if (_ocrLoading) {
      return [
        const Divider(height: 24, color: AppColors.border),
        Row(
          children: [
            const SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.textSecondary),
            ),
            const SizedBox(width: 10),
            Text(
              isDe ? 'Rechnung wird gelesen …' : 'Reading invoice …',
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600),
            ),
          ],
        ),
      ];
    }
    final rows = <List<String?>>[
      [isDe ? 'Name' : 'Name', _ocrStr('name')],
      [isDe ? 'Absender' : 'Issuer', _ocrStr('issuer')],
      [_ocr?['iban_valid'] == false ? 'IBAN ⚠' : 'IBAN', _ocrStr('iban')],
      ['BIC', _ocrStr('bic')],
      [isDe ? 'Telefon' : 'Phone', _ocrStr('phone')],
      ['E-Mail', _ocrStr('email')],
    ].where((r) => r[1] != null).toList();
    final out = <Widget>[];
    for (final r in rows) {
      out.add(const Divider(height: 24, color: AppColors.border));
      out.add(InkWell(
        onTap: () {
          Clipboard.setData(ClipboardData(text: r[1]!));
          AppSnackbar.success(context, isDe ? '${r[0]} kopiert' : '${r[0]} copied');
        },
        child: _detailRow(r[0]!, r[1]!),
      ));
    }
    return out;
  }

  Color _parseHex(String hex, {Color fallback = const Color(0xFF374151)}) {
    try {
      final clean = hex.replaceAll('#', '').trim();
      if (clean.length == 6) {
        return Color(int.parse('FF$clean', radix: 16));
      } else if (clean.length == 8) {
        return Color(int.parse(clean, radix: 16));
      }
      return fallback;
    } catch (_) {
      return fallback;
    }
  }

  Future<void> _viewInvoicePdf() async {
    final isDe = AppTranslations.currentLang == 'de';
    setState(() => _isDownloading = true);
    try {
      final file = await ApiService.downloadFinTaxInvoicePdf(_invoice.id, _invoice.invoiceNumber);
      if (file != null && await file.exists()) {
        final res = await OpenFilex.open(file.path);
        if (res.type != ResultType.done && mounted) {
          AppSnackbar.info(context, isDe ? 'Rechnung geöffnet: ${file.path}' : 'Invoice opened: ${file.path}');
        }
      } else {
        if (mounted) {
          AppSnackbar.error(context, isDe ? 'Rechnung konnte nicht heruntergeladen werden' : 'Could not download invoice');
        }
      }
    } catch (e) {
      if (mounted) {
        AppSnackbar.error(context, '${isDe ? "Fehler" : "Error"}: $e');
      }
    } finally {
      if (mounted) {
        setState(() => _isDownloading = false);
      }
    }
  }

  Future<void> _downloadInvoice() async {
    final isDe = AppTranslations.currentLang == 'de';
    setState(() => _isDownloading = true);
    try {
      final file = await ApiService.downloadFinTaxInvoicePdf(_invoice.id, _invoice.invoiceNumber);
      if (file != null && mounted) {
        AppSnackbar.success(
          context,
          isDe ? 'Rechnung gespeichert: ${file.path.split(RegExp(r"[/\\]")).last}' : 'Invoice saved: ${file.path.split(RegExp(r"[/\\]")).last}',
        );
      } else if (mounted) {
        AppSnackbar.error(context, isDe ? 'Download fehlgeschlagen' : 'Download failed');
      }
    } catch (e) {
      if (mounted) {
        AppSnackbar.error(context, '$e');
      }
    } finally {
      if (mounted) {
        setState(() => _isDownloading = false);
      }
    }
  }

  /// 2026-11-14 → 14/11/2026
  String _dmy(String iso) {
    final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(iso);
    return m == null ? iso : '${m.group(3)}/${m.group(2)}/${m.group(1)}';
  }

  /// EPC / GiroCode QR content: German banking apps scan it and fill in recipient, IBAN, amount and reference.
  String _epcPayload({
    required String name,
    required String iban,
    required String bic,
    required double amount,
    required String reference,
  }) {
    String cut(String s, int n) => s.length > n ? s.substring(0, n) : s;
    return [
      'BCD',
      '002',
      '1',
      'SCT',
      bic.replaceAll(' ', ''),
      cut(name, 70),
      iban.replaceAll(' ', '').toUpperCase(),
      'EUR${amount.toStringAsFixed(2)}',
      '',
      '',
      cut(reference, 140),
    ].join('\n');
  }

  double? _parseAmount(String raw) {
    var s = raw.trim().replaceAll(' ', '').replaceAll('€', '');
    if (s.isEmpty) return null;
    if (s.contains(',')) s = s.replaceAll('.', '').replaceAll(',', '.');
    return double.tryParse(s);
  }

  /// "I have paid": tell FinTax about the transfer; staff check the bank and book it.
  Future<void> _reportPayment(BuildContext sheetCtx, double amount, bool isDe) async {
    final res = await ApiService.sendFinTaxPaymentNotice(_invoice.id, amount: amount);
    if (!mounted) return;
    if (res['success'] == true) {
      if (sheetCtx.mounted) Navigator.pop(sheetCtx);
      final inv = res['invoice'];
      if (inv is Map) {
        setState(() {
          _invoice = FinTaxInvoice.fromJson(Map<String, dynamic>.from(inv));
          _changed = true;
        });
      }
      AppSnackbar.success(
        context,
        isDe
            ? 'Danke! Ihre Zahlung über ${amount.toStringAsFixed(2)} € wurde an FinTax gemeldet.'
            : 'Thank you! Your payment of ${amount.toStringAsFixed(2)} € was reported to FinTax.',
      );
    } else {
      AppSnackbar.error(context, (res['error'] ?? (isDe ? 'Meldung fehlgeschlagen' : 'Could not send')).toString());
    }
  }

  void _showPayNowSheet(bool isDe) {
    // FinTax bank account comes from the server settings (never hard-coded in the app)
    final recipient = _invoice.paymentRecipient ?? 'FinTax';
    final iban = _invoice.paymentIban ?? '';
    final bic = _invoice.paymentBic ?? '';
    final bank = _invoice.paymentBank ?? '';
    final reference = _invoice.invoiceNumber;
    // Only what is still open (part payments already received are deducted).
    final open = _invoice.remainingAmount;
    bool full = true;
    bool sending = false;
    final amountCtrl = TextEditingController();

    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF1E293B),
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheet) {
            final custom = _parseAmount(amountCtrl.text);
            final customOk = custom != null && custom > 0 && custom <= open + 0.001;
            final amount = full ? open : (customOk ? custom! : 0.0);
            final amountFormatted = '${amount.toStringAsFixed(2)} €';
            final canPay = amount > 0;
            final mq = MediaQuery.of(ctx);

            Widget choice(String label, bool selected, VoidCallback onTap) => Expanded(
                  child: GestureDetector(
                    onTap: onTap,
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 11),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: selected ? const Color(0xFF10B981) : const Color(0xFF0F172A),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: selected ? const Color(0xFF10B981) : AppColors.border),
                      ),
                      child: Text(
                        label,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: selected ? Colors.white : Colors.white70,
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ),
                );

            return Padding(
              padding: EdgeInsets.only(bottom: mq.viewInsets.bottom),
              child: SingleChildScrollView(
                padding: EdgeInsets.fromLTRB(20, 20, 20, 24 + mq.viewPadding.bottom),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(8),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF064E3B),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: const Icon(Icons.account_balance_rounded, color: Color(0xFF34D399), size: 20),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  isDe ? 'Banküberweisung an FinTax' : 'Bank transfer to FinTax',
                                  style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
                                ),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          icon: const Icon(Icons.close_rounded, color: Colors.white60),
                          onPressed: () => Navigator.pop(ctx),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),

                    // 1. How much?
                    Text(
                      isDe ? 'Wie viel möchten Sie zahlen?' : 'How much do you want to pay?',
                      style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        choice(
                          '${isDe ? 'Gesamt' : 'Full'}\n${open.toStringAsFixed(2)} €',
                          full,
                          () => setSheet(() => full = true),
                        ),
                        const SizedBox(width: 8),
                        choice(isDe ? 'Teilbetrag' : 'Part amount', !full, () => setSheet(() => full = false)),
                      ],
                    ),
                    if (!full) ...[
                      const SizedBox(height: 10),
                      TextField(
                        controller: amountCtrl,
                        autofocus: true,
                        keyboardType: const TextInputType.numberWithOptions(decimal: true),
                        style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
                        onChanged: (_) => setSheet(() {}),
                        decoration: InputDecoration(
                          hintText: '0,00',
                          hintStyle: const TextStyle(color: Colors.white38),
                          suffixText: '€',
                          suffixStyle: const TextStyle(color: Colors.white70),
                          filled: true,
                          fillColor: const Color(0xFF0F172A),
                          errorText: amountCtrl.text.trim().isNotEmpty && !customOk
                              ? (isDe
                                  ? 'Betrag zwischen 0,01 und ${open.toStringAsFixed(2)} €'
                                  : 'Amount between 0.01 and ${open.toStringAsFixed(2)} €')
                              : null,
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          enabledBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12),
                            borderSide: const BorderSide(color: AppColors.border),
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 18),

                    // 2. Pay: QR code for the banking app + bank details to copy
                    if (iban.isEmpty)
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0F172A),
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Text(
                          isDe
                              ? 'Bitte verwenden Sie die Bankverbindung auf der Rechnung (PDF). Verwendungszweck: $reference'
                              : 'Please use the bank details shown on the invoice (PDF). Reference: $reference',
                          style: const TextStyle(color: Colors.white70, fontSize: 12.5, height: 1.35),
                        ),
                      )
                    else ...[
                      if (canPay)
                        Center(
                          child: Column(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(14),
                                ),
                                child: QrImageView(
                                  data: _epcPayload(
                                    name: recipient,
                                    iban: iban,
                                    bic: bic,
                                    amount: amount,
                                    reference: reference,
                                  ),
                                  version: QrVersions.auto,
                                  size: 190,
                                  backgroundColor: Colors.white,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                isDe
                                    ? 'Mit Ihrer Banking-App scannen (Foto-/QR-Überweisung, GiroCode)'
                                    : 'Scan with your banking app (photo / QR transfer, GiroCode)',
                                textAlign: TextAlign.center,
                                style: const TextStyle(color: Colors.white60, fontSize: 11.5),
                              ),
                            ],
                          ),
                        ),
                      const SizedBox(height: 14),
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0F172A),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          children: [
                            _bankCopyRow(isDe ? 'Empfänger' : 'Recipient', recipient, isDe),
                            const Divider(height: 18, color: AppColors.border),
                            _bankCopyRow('IBAN', iban, isDe),
                            if (bic.isNotEmpty) ...[
                              const Divider(height: 18, color: AppColors.border),
                              _bankCopyRow('BIC', bic, isDe),
                            ],
                            if (bank.isNotEmpty) ...[
                              const Divider(height: 18, color: AppColors.border),
                              _bankCopyRow('Bank', bank, isDe),
                            ],
                            const Divider(height: 18, color: AppColors.border),
                            _bankCopyRow(isDe ? 'Verwendungszweck' : 'Reference', reference, isDe, highlight: true),
                            const Divider(height: 18, color: AppColors.border),
                            _bankCopyRow(isDe ? 'Betrag' : 'Amount', amountFormatted, isDe, highlight: true),
                          ],
                        ),
                      ),
                      const SizedBox(height: 10),
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton.icon(
                          onPressed: () {
                            final allText = [
                              recipient,
                              'IBAN: $iban',
                              if (bic.isNotEmpty) 'BIC: $bic',
                              if (bank.isNotEmpty) 'Bank: $bank',
                              'Verwendungszweck / Reference: $reference',
                              'Betrag / Amount: $amountFormatted',
                            ].join('\n');
                            Clipboard.setData(ClipboardData(text: allText));
                            AppSnackbar.success(
                              context,
                              isDe ? 'Bankverbindung komplett kopiert' : 'Bank details copied to clipboard',
                            );
                          },
                          icon: const Icon(Icons.copy_rounded, size: 18),
                          label: Text(isDe ? 'Alle Bankdaten kopieren' : 'Copy all transfer details'),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            side: const BorderSide(color: AppColors.border),
                            padding: const EdgeInsets.symmetric(vertical: 13),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 18),

                    // 3. After the transfer: tell FinTax
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        onPressed: !canPay || sending
                            ? null
                            : () async {
                                setSheet(() => sending = true);
                                await _reportPayment(ctx, amount, isDe);
                                if (ctx.mounted) setSheet(() => sending = false);
                              },
                        icon: sending
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                              )
                            : const Icon(Icons.check_circle_rounded, size: 20),
                        label: Text(
                          isDe
                              ? 'Ich habe ${canPay ? amountFormatted : ''} überwiesen'
                              : 'I have paid ${canPay ? amountFormatted : ''}',
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF10B981),
                          foregroundColor: Colors.white,
                          disabledBackgroundColor: const Color(0xFF10B981).withValues(alpha: 0.35),
                          padding: const EdgeInsets.symmetric(vertical: 15),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      isDe
                          ? 'Erst nach der Überweisung tippen. FinTax prüft den Eingang und bucht die Zahlung.'
                          : 'Tap only after the transfer. FinTax checks the bank and books the payment.',
                      style: const TextStyle(color: Colors.white54, fontSize: 11.5, height: 1.35),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Widget _bankCopyRow(String label, String value, bool isDe, {bool highlight = false}) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: const TextStyle(color: Colors.white60, fontSize: 12.5, fontWeight: FontWeight.w600),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: TextStyle(
              color: highlight ? const Color(0xFF34D399) : Colors.white,
              fontSize: 13,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
        const SizedBox(width: 8),
        GestureDetector(
          onTap: () {
            Clipboard.setData(ClipboardData(text: value));
            AppSnackbar.success(
              context,
              isDe ? '$label kopiert' : '$label copied',
            );
          },
          child: const Padding(
            padding: EdgeInsets.all(4.0),
            child: Icon(Icons.copy_rounded, color: Color(0xFF38BDF8), size: 16),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

        final badgeBg = _parseHex(_invoice.badgeBgColor);
        final badgeText = _parseHex(_invoice.badgeTextColor, fallback: Colors.white);
        final bannerText = _invoice.getAlertBanner(isDe);

        Color bannerBg;
        Color bannerBorder;
        Color bannerTextColor;

        if (_invoice.alertBannerType == 'red') {
          bannerBg = const Color(0xFF7F1D1D).withValues(alpha: 0.65);
          bannerBorder = const Color(0xFF991B1B);
          bannerTextColor = const Color(0xFFFCA5A5);
        } else if (_invoice.alertBannerType == 'amber') {
          bannerBg = const Color(0xFF78350F).withValues(alpha: 0.65);
          bannerBorder = const Color(0xFF92400E);
          bannerTextColor = const Color(0xFFFDE68A);
        } else {
          bannerBg = const Color(0xFF064E3B).withValues(alpha: 0.65);
          bannerBorder = const Color(0xFF047857);
          bannerTextColor = const Color(0xFFA7F3D0);
        }

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Top App Bar
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context, _changed),
                        child: Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(13),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 20),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          isDe ? 'Rechnungen von FinTax' : 'Invoices from FinTax',
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 19,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                      // DE | EN Toggle Pill
                      Container(
                        decoration: BoxDecoration(
                          color: const Color(0xFF1E293B),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            GestureDetector(
                              onTap: () => AppTranslations.changeLanguage('de'),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                decoration: BoxDecoration(
                                  color: isDe ? Colors.white : Colors.transparent,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: Text(
                                  'DE',
                                  style: TextStyle(
                                    color: isDe ? Colors.black : Colors.white60,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                            ),
                            GestureDetector(
                              onTap: () => AppTranslations.changeLanguage('en'),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                decoration: BoxDecoration(
                                  color: !isDe ? Colors.white : Colors.transparent,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: Text(
                                  'EN',
                                  style: TextStyle(
                                    color: !isDe ? Colors.black : Colors.white60,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),

                // Main Content
                Expanded(
                  child: ListView(
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    children: [
                      Text(
                        _invoice.invoiceNumber,
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        _invoice.title,
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 22,
                          fontWeight: FontWeight.w900,
                          height: 1.2,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        '${_invoice.amount.toStringAsFixed(2)} €',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 32,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      const SizedBox(height: 10),

                      // Status Badge
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                          decoration: BoxDecoration(
                            color: badgeBg,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            _invoice.getBadgeLabel(isDe),
                            style: TextStyle(
                              color: badgeText,
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 14),

                      // Status Alert Banner (Amber for Overdue, Red for Reminder, Green for Paid)
                      if (bannerText != null && bannerText.isNotEmpty) ...[
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: bannerBg,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: bannerBorder),
                          ),
                          child: Text(
                            bannerText,
                            style: TextStyle(
                              color: bannerTextColor,
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              height: 1.35,
                            ),
                          ),
                        ),
                        const SizedBox(height: 20),
                      ],

                      // Payments: paid so far / still open + history (part payments)
                      if (_invoice.paidAmount > 0 || _invoice.payments.isNotEmpty) ...[
                        _paymentsCard(isDe),
                        const SizedBox(height: 20),
                      ],

                      // Detail Card Table
                      Container(
                        padding: const EdgeInsets.all(18),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          children: [
                            _detailRow(isDe ? 'Rechnungsnummer' : 'Invoice number', _invoice.invoiceNumber),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(isDe ? 'Rechnungsdatum' : 'Invoice date', _dmy(_invoice.invoiceDate)),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(isDe ? 'Fällig am' : 'Due on', _dmy(_invoice.dueDate)),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Leistung' : 'Service',
                              _invoice.serviceDescription.isNotEmpty ? _invoice.serviceDescription : _invoice.title,
                            ),
                            // name, IBAN, phone … read from the invoice file (tap to copy)
                            ..._ocrRows(isDe),
                          ],
                        ),
                      ),
                      const SizedBox(height: 20),

                      // View invoice primary button (Green outline)
                      OutlinedButton(
                        onPressed: _isDownloading ? null : _viewInvoicePdf,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFF10B981),
                          side: const BorderSide(color: Color(0xFF059669), width: 1.5),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                          padding: const EdgeInsets.symmetric(vertical: 16),
                        ),
                        child: _isDownloading
                            ? const SizedBox(
                                height: 20,
                                width: 20,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF10B981)),
                              )
                            : Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  const Icon(Icons.description_outlined, color: Color(0xFF10B981), size: 20),
                                  const SizedBox(width: 8),
                                  Text(
                                    isDe ? 'Rechnung anzeigen' : 'View invoice',
                                    style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: Color(0xFF10B981)),
                                  ),
                                ],
                              ),
                      ),
                      const SizedBox(height: 14),

                      // Download & Pay now action row
                      Row(
                        children: [
                          Expanded(
                            child: ElevatedButton(
                              onPressed: _isDownloading ? null : _downloadInvoice,
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF1E293B),
                                foregroundColor: Colors.white,
                                elevation: 0,
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                padding: const EdgeInsets.symmetric(vertical: 16),
                              ),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  const Icon(Icons.download_rounded, size: 18),
                                  const SizedBox(width: 6),
                                  Text(
                                    isDe ? 'Herunterladen' : 'Download',
                                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5),
                                  ),
                                ],
                              ),
                            ),
                          ),
                          if (!_invoice.isPaid && !_invoice.isClosed) ...[
                            const SizedBox(width: 12),
                            Expanded(
                              child: ElevatedButton(
                                onPressed: () => _showPayNowSheet(isDe),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFF10B981),
                                  foregroundColor: Colors.white,
                                  elevation: 0,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                  padding: const EdgeInsets.symmetric(vertical: 16),
                                ),
                                child: Text(
                                  isDe ? 'Jetzt zahlen' : 'Pay now',
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5),
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 20),

                      // Bottom notice
                      Text(
                        isDe
                            ? 'Sobald Ihre Zahlung bei uns eingeht, markieren wir die Rechnung als bezahlt. Dies dauert in der Regel 1 bis 3 Werktage.'
                            : 'As soon as your payment reaches us, we mark the invoice as paid. This usually takes 1 to 3 working days.',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: 24),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _paymentsCard(bool isDe) {
    final total = _invoice.amount;
    final paid = _invoice.paidAmount;
    final rest = _invoice.remainingAmount;
    final progress = total > 0 ? (paid / total).clamp(0.0, 1.0) : 0.0;
    const green = Color(0xFF10B981);
    const red = Color(0xFFEF4444);
    Widget amountCol(String label, double value, Color color) => Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5, fontWeight: FontWeight.w600)),
              const SizedBox(height: 3),
              Text('${value.toStringAsFixed(2)} €', style: TextStyle(color: color, fontSize: 15.5, fontWeight: FontWeight.w900)),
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
          Text(
            isDe ? 'Zahlungen' : 'Payments',
            style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w900),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              amountCol(isDe ? 'Rechnung' : 'Invoice', total, AppColors.textPrimary),
              amountCol(isDe ? 'Bezahlt' : 'Paid', paid, green),
              amountCol(isDe ? 'Noch offen' : 'Still open', rest, rest > 0 ? red : green),
            ],
          ),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: LinearProgressIndicator(
              value: progress,
              minHeight: 8,
              backgroundColor: red.withValues(alpha: 0.18),
              valueColor: const AlwaysStoppedAnimation<Color>(green),
            ),
          ),
          if (_invoice.payments.isNotEmpty) ...[
            const SizedBox(height: 14),
            ..._invoice.payments.map(
              (p) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  children: [
                    const Icon(Icons.check_circle_rounded, color: green, size: 18),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(_dmy(p.paidOn), style: const TextStyle(color: AppColors.textPrimary, fontSize: 13, fontWeight: FontWeight.w700)),
                          if (p.note != null)
                            Text(p.note!, style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5)),
                        ],
                      ),
                    ),
                    Text('${p.amount.toStringAsFixed(2)} €', style: const TextStyle(color: green, fontSize: 13.5, fontWeight: FontWeight.w800)),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _detailRow(String label, String value) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600)),
        const SizedBox(width: 16),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w800),
          ),
        ),
      ],
    );
  }
}
