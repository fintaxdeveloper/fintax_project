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

  Widget _ocrCard(bool isDe) {
    final amount = _ocr?['amount'];
    final currency = _ocrStr('currency') ?? 'EUR';
    final rows = <List<String?>>[
      [isDe ? 'Name' : 'Name', _ocrStr('name')],
      [isDe ? 'Absender' : 'Issuer', _ocrStr('issuer')],
      ['IBAN', _ocrStr('iban')],
      ['BIC', _ocrStr('bic')],
      [isDe ? 'Telefon' : 'Phone', _ocrStr('phone')],
      ['E-Mail', _ocrStr('email')],
      [
        isDe ? 'Betrag' : 'Amount',
        amount is num ? '${amount.toStringAsFixed(2)} ${currency == 'EUR' ? '€' : currency}' : null,
      ],
      [isDe ? 'Rechnungsdatum' : 'Invoice date', _ocrStr('invoice_date') != null ? _dmy(_ocrStr('invoice_date')!) : null],
      [isDe ? 'Fällig am' : 'Due on', _ocrStr('due_date') != null ? _dmy(_ocrStr('due_date')!) : null],
    ].where((r) => r[1] != null).toList();

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFF1E1B4B).withValues(alpha: 0.55),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: const Color(0xFF4338CA)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (_ocrLoading)
                const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFFA5B4FC)),
                )
              else
                const Icon(Icons.document_scanner_outlined, size: 18, color: Color(0xFFA5B4FC)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  _ocrLoading
                      ? (isDe ? 'Rechnung wird gelesen …' : 'Reading invoice …')
                      : (isDe ? 'Aus der Rechnung gelesen' : 'Read from the invoice'),
                  style: const TextStyle(color: Color(0xFFC7D2FE), fontSize: 14, fontWeight: FontWeight.w800),
                ),
              ),
              if (!_ocrLoading && _ocr != null)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                    color: const Color(0xFF312E81),
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: Text(
                    _ocr?['_source'] == 'pdf_text' ? 'Text' : 'OCR',
                    style: const TextStyle(color: Color(0xFFA5B4FC), fontSize: 11, fontWeight: FontWeight.w800),
                  ),
                ),
            ],
          ),
          if (!_ocrLoading) ...[
            const SizedBox(height: 10),
            if (rows.isEmpty)
              Row(
                children: [
                  Expanded(
                    child: Text(
                      isDe ? 'Keine Angaben gefunden.' : 'No details found.',
                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
                    ),
                  ),
                  TextButton(
                    onPressed: _readInvoice,
                    child: Text(isDe ? 'Erneut' : 'Retry'),
                  ),
                ],
              )
            else
              ...rows.map((r) => Padding(
                    padding: const EdgeInsets.symmetric(vertical: 5),
                    child: InkWell(
                      onTap: () {
                        Clipboard.setData(ClipboardData(text: r[1]!));
                        AppSnackbar.success(context, isDe ? '${r[0]} kopiert' : '${r[0]} copied');
                      },
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 110,
                            child: Text(
                              r[0]!,
                              style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5, fontWeight: FontWeight.w600),
                            ),
                          ),
                          Expanded(
                            child: Text(
                              r[1]!,
                              style: const TextStyle(color: AppColors.textPrimary, fontSize: 13, fontWeight: FontWeight.w800),
                            ),
                          ),
                          const Icon(Icons.copy_rounded, size: 14, color: AppColors.textSecondary),
                        ],
                      ),
                    ),
                  )),
            const SizedBox(height: 6),
            Text(
              isDe ? 'Automatisch gelesen – bitte mit der Rechnung vergleichen. Tippen zum Kopieren.' : 'Read automatically – please compare with the invoice. Tap to copy.',
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 11, height: 1.3),
            ),
          ],
        ],
      ),
    );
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

  void _showPayNowSheet(bool isDe) {
    // FinTax bank account comes from the server settings (never hard-coded in the app)
    final recipient = _invoice.paymentRecipient ?? 'FinTax';
    final iban = _invoice.paymentIban ?? '';
    final bic = _invoice.paymentBic ?? '';
    final bank = _invoice.paymentBank ?? '';
    if (iban.isEmpty) {
      AppSnackbar.error(
        context,
        isDe
            ? 'Bitte verwenden Sie die Bankverbindung auf der Rechnung (PDF).'
            : 'Please use the bank details shown on the invoice (PDF).',
      );
      return;
    }
    final reference = _invoice.invoiceNumber;
    final amountFormatted = '${_invoice.amount.toStringAsFixed(2)} €';

    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF1E293B),
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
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
                        Text(
                          isDe ? 'Banküberweisung an FinTax' : 'Bank Transfer to FinTax',
                          style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
                        ),
                      ],
                    ),
                    IconButton(
                      icon: const Icon(Icons.close_rounded, color: Colors.white60),
                      onPressed: () => Navigator.pop(ctx),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  isDe
                      ? 'Bitte überweisen Sie den fälligen Betrag unter Angabe der Rechnungsnummer im Verwendungszweck:'
                      : 'Please transfer the due amount with your invoice number as the payment reference:',
                  style: const TextStyle(color: Colors.white70, fontSize: 12.5, height: 1.35),
                ),
                const SizedBox(height: 18),

                // Bank details card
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
                      const Divider(height: 18, color: AppColors.border),
                      _bankCopyRow('BIC', bic, isDe),
                      const Divider(height: 18, color: AppColors.border),
                      _bankCopyRow(isDe ? 'Bank' : 'Bank', bank, isDe),
                      const Divider(height: 18, color: AppColors.border),
                      _bankCopyRow(isDe ? 'Verwendungszweck' : 'Reference', reference, isDe, highlight: true),
                      const Divider(height: 18, color: AppColors.border),
                      _bankCopyRow(isDe ? 'Betrag' : 'Amount', amountFormatted, isDe, highlight: true),
                    ],
                  ),
                ),
                const SizedBox(height: 18),

                // Copy all button
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    onPressed: () {
                      final allText = '''
$recipient
IBAN: $iban
BIC: $bic
Bank: $bank
Verwendungszweck / Reference: $reference
Betrag / Amount: $amountFormatted
''';
                      Clipboard.setData(ClipboardData(text: allText.trim()));
                      Navigator.pop(ctx);
                      AppSnackbar.success(
                        context,
                        isDe ? 'Bankverbindung komplett kopiert' : 'Bank details copied to clipboard',
                      );
                    },
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF10B981),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.copy_rounded, size: 18),
                        const SizedBox(width: 8),
                        Text(
                          isDe ? 'Alle Bankdaten kopieren' : 'Copy all transfer details',
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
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
                        onTap: () => Navigator.pop(context),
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
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),

                      // Fields read from the invoice file (OCR)
                      _ocrCard(isDe),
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
