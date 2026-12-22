import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:open_filex/open_filex.dart';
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

  double? _parseAmount(String raw) {
    var s = raw.trim().replaceAll(' ', '').replaceAll('€', '');
    if (s.isEmpty) return null;
    if (s.contains(',')) s = s.replaceAll('.', '').replaceAll(',', '.');
    return double.tryParse(s);
  }

  /// Pay now: the client enters an amount (full or part) and pays; the payment is booked on the invoice.
  void _showPayNowSheet(bool isDe) {
    final open = _invoice.remainingAmount;
    final amountCtrl = TextEditingController(text: open.toStringAsFixed(2).replaceAll('.', ','));
    bool sending = false;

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
            final amount = _parseAmount(amountCtrl.text);
            final valid = amount != null && amount > 0 && amount <= open + 0.001;
            final mq = MediaQuery.of(ctx);
            return Padding(
              padding: EdgeInsets.only(bottom: mq.viewInsets.bottom),
              child: SingleChildScrollView(
                padding: EdgeInsets.fromLTRB(20, 20, 20, 24 + mq.viewPadding.bottom),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            isDe ? 'Rechnung bezahlen' : 'Pay invoice',
                            style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w900),
                          ),
                        ),
                        IconButton(
                          icon: const Icon(Icons.close_rounded, color: Colors.white60),
                          onPressed: () => Navigator.pop(ctx),
                        ),
                      ],
                    ),
                    Text(
                      '${_invoice.invoiceNumber} · ${isDe ? 'noch offen' : 'still open'} ${open.toStringAsFixed(2)} €',
                      style: const TextStyle(color: Colors.white70, fontSize: 13),
                    ),
                    const SizedBox(height: 16),
                    Text(
                      isDe ? 'Betrag' : 'Amount',
                      style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: amountCtrl,
                      autofocus: true,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900),
                      onChanged: (_) => setSheet(() {}),
                      decoration: InputDecoration(
                        hintText: '0,00',
                        hintStyle: const TextStyle(color: Colors.white38),
                        suffixText: '€',
                        suffixStyle: const TextStyle(color: Colors.white70, fontSize: 18),
                        filled: true,
                        fillColor: const Color(0xFF0F172A),
                        errorText: amountCtrl.text.trim().isNotEmpty && !valid
                            ? (isDe
                                ? 'Betrag zwischen 0,01 und ${open.toStringAsFixed(2)} €'
                                : 'Amount between 0.01 and ${open.toStringAsFixed(2)} €')
                            : null,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                      ),
                    ),
                    const SizedBox(height: 18),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton(
                        onPressed: !valid || sending
                            ? null
                            : () async {
                                final pay = amount!;
                                setSheet(() => sending = true);
                                final res = await ApiService.payFinTaxInvoice(_invoice.id, amount: pay);
                                if (!mounted) return;
                                if (res['success'] == true) {
                                  if (ctx.mounted) Navigator.pop(ctx);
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
                                        ? '${pay.toStringAsFixed(2)} € bezahlt'
                                        : '${pay.toStringAsFixed(2)} € paid',
                                  );
                                } else {
                                  if (ctx.mounted) setSheet(() => sending = false);
                                  AppSnackbar.error(
                                    context,
                                    (res['error'] ?? (isDe ? 'Zahlung fehlgeschlagen' : 'Payment failed')).toString(),
                                  );
                                }
                              },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF10B981),
                          foregroundColor: Colors.white,
                          disabledBackgroundColor: const Color(0xFF10B981).withValues(alpha: 0.35),
                          padding: const EdgeInsets.symmetric(vertical: 16),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        child: sending
                            ? const SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                              )
                            : Text(
                                valid
                                    ? (isDe ? '${amount!.toStringAsFixed(2)} € bezahlen' : 'Pay ${amount!.toStringAsFixed(2)} €')
                                    : (isDe ? 'Bezahlen' : 'Pay'),
                                style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15.5),
                              ),
                      ),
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
