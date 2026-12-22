import 'dart:async';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../../../../../core/l10n/translations.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../../../core/widgets/app_snackbar.dart';
import '../../../../../../models/document_item.dart';
import '../../../../../../services/api_service.dart';
import '../../../../authentication/models/user_model.dart';
import '../../../../documents/presentation/screens/document_viewer_screen.dart';
import '../../logic/controllers/bank_controller.dart';
import '../../models/bank_model.dart';
import '../widgets/bank_month_accordion_widget.dart';
import '../widgets/bank_upload_flow_sheet.dart';

class BankAccountMonthsScreen extends StatefulWidget {
  final UserModel user;
  final BankAccountSlotModel account;
  final BankController controller;

  const BankAccountMonthsScreen({
    super.key,
    required this.user,
    required this.account,
    required this.controller,
  });

  @override
  State<BankAccountMonthsScreen> createState() => _BankAccountMonthsScreenState();
}

class _BankAccountMonthsScreenState extends State<BankAccountMonthsScreen> {
  static const _monthsEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  static const _monthsDe = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
  ];

  Timer? _pollTimer;
  Worker? _monthsWorker;
  late int _selectedMonth;
  late int _selectedYear;

  @override
  void initState() {
    super.initState();
    _selectedMonth = widget.controller.month.clamp(1, 12);
    _selectedYear = widget.controller.year;
    _monthsWorker = ever(widget.controller.accountMonths, (_) => _syncPolling());
    widget.controller.loadAccountMonths(widget.account).then((_) => _syncPolling());
  }

  void _syncPolling() {
    if (!mounted) return;
    final anyProcessing = widget.controller.accountMonths.any((m) => m.anyProcessing);
    if (anyProcessing && _pollTimer == null) {
      _pollTimer = Timer.periodic(const Duration(seconds: 10), (_) {
        if (mounted) widget.controller.loadAccountMonths(widget.account, silent: true);
      });
    } else if (!anyProcessing && _pollTimer != null) {
      _pollTimer?.cancel();
      _pollTimer = null;
    }
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _monthsWorker?.dispose();
    super.dispose();
  }

  Future<void> _showAnswerDialog(BankMonthModel month, BankEntryModel entry, bool isDe) async {
    final ctrl = TextEditingController();
    final choice = await showDialog<String>(
      context: context,
      builder: (dCtx) => AlertDialog(
        backgroundColor: AppColors.surface,
        title: Text(
          isDe ? 'Antwort senden' : 'Answer',
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              '${entry.date} · ${entry.text} (${entry.amount.toStringAsFixed(2)} €)',
              style: const TextStyle(fontSize: 12.5, color: AppColors.textSecondary, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 12),
            OutlinedButton(
              onPressed: () => Navigator.pop(dCtx, 'Receipt will follow'),
              child: Text(isDe ? 'Beleg wird nachgereicht' : 'Receipt will follow'),
            ),
            const SizedBox(height: 6),
            OutlinedButton(
              onPressed: () => Navigator.pop(dCtx, 'No receipt available'),
              child: Text(isDe ? 'Kein Beleg vorhanden' : 'No receipt available'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: ctrl,
              decoration: InputDecoration(
                hintText: isDe ? 'Kommentar (z. B. Skonto, Teilzahlung)...' : 'Comment (e.g. discount, partial payment)...',
                border: const OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dCtx), child: Text(isDe ? 'Abbrechen' : 'Cancel')),
          ElevatedButton(
            onPressed: () {
              final t = ctrl.text.trim();
              if (t.isNotEmpty) Navigator.pop(dCtx, t);
            },
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white),
            child: Text(isDe ? 'Senden' : 'Send'),
          ),
        ],
      ),
    );

    // dispose only after the closing animation, the dialog TextField still uses the controller until then
    Future.delayed(const Duration(milliseconds: 400), ctrl.dispose);

    if (choice == null || choice.isEmpty || !mounted) return;
    final ok = await widget.controller.submitAnswer(
      account: widget.account,
      monthKey: month.monthKey,
      entryId: entry.id,
      answer: choice,
    );
    if (!mounted) return;
    if (ok) {
      AppSnackbar.success(context, isDe ? 'Antwort gespeichert' : 'Answer saved');
    } else {
      AppSnackbar.error(context, isDe ? 'Speichern fehlgeschlagen' : 'Failed to save answer');
    }
  }

  Widget _buildTopUploadCard(bool isDe) {
    final nowYear = DateTime.now().year;
    final years = <int>{
      for (var y = nowYear - 5; y <= nowYear + 1; y++) y,
      _selectedYear,
    }.toList()
      ..sort((a, b) => b.compareTo(a));
    final monthNames = isDe ? _monthsDe : _monthsEn;

    Widget dropdownBox<T>({
      required T value,
      required List<DropdownMenuItem<T>> items,
      required ValueChanged<T?> onChanged,
    }) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
        decoration: BoxDecoration(
          color: AppColors.background,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: AppColors.border),
        ),
        child: DropdownButtonHideUnderline(
          child: DropdownButton<T>(
            value: value,
            isExpanded: true,
            dropdownColor: AppColors.surface,
            icon: const Icon(Icons.keyboard_arrow_down_rounded, color: AppColors.textSecondary, size: 20),
            style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w700),
            items: items,
            onChanged: onChanged,
          ),
        ),
      );
    }

    Widget dashedUploadTile({
      required IconData icon,
      required String label,
      required VoidCallback onTap,
    }) {
      return Expanded(
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(14),
            child: CustomPaint(
              painter: _DashedBorderPainter(
                color: AppColors.primary.withValues(alpha: 0.6),
                radius: 14,
              ),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 16),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.04),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 38,
                      height: 38,
                      decoration: BoxDecoration(
                        color: AppColors.blueBox,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(icon, color: AppColors.blueIcon, size: 20),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      label,
                      textAlign: TextAlign.center,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                flex: 3,
                child: dropdownBox<int>(
                  value: _selectedMonth,
                  items: [
                    for (var i = 0; i < 12; i++)
                      DropdownMenuItem<int>(value: i + 1, child: Text(monthNames[i])),
                  ],
                  onChanged: (v) {
                    if (v != null) setState(() => _selectedMonth = v);
                  },
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                flex: 2,
                child: dropdownBox<int>(
                  value: _selectedYear,
                  items: [
                    for (final y in years)
                      DropdownMenuItem<int>(value: y, child: Text('$y')),
                  ],
                  onChanged: (v) {
                    if (v != null) setState(() => _selectedYear = v);
                  },
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              dashedUploadTile(
                icon: Icons.description_outlined,
                label: isDe ? 'Kontoauszug hochladen' : 'Upload bank statement',
                onTap: () => showBankUploadFlowSheet(
                  context: context,
                  controller: widget.controller,
                  account: widget.account,
                  month: _selectedMonth,
                  year: _selectedYear,
                  isDe: isDe,
                  forcedType: 'statement',
                ),
              ),
              const SizedBox(width: 10),
              dashedUploadTile(
                icon: Icons.receipt_long_outlined,
                label: isDe ? 'Beleg hochladen' : 'Upload receipt',
                onTap: () => showBankUploadFlowSheet(
                  context: context,
                  controller: widget.controller,
                  account: widget.account,
                  month: _selectedMonth,
                  year: _selectedYear,
                  isDe: isDe,
                  forcedType: 'receipt',
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.surface,
            elevation: 0,
            iconTheme: const IconThemeData(color: AppColors.textPrimary),
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${widget.account.bankName} ··· ${widget.account.last4}',
                  style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w800),
                ),
                Text(
                  isDe ? 'Dokumente nach Monat' : 'Documents by month',
                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                ),
              ],
            ),
          ),
          body: Obx(() {
            if (widget.controller.monthsLoading.value) {
              return const Center(child: CircularProgressIndicator(color: AppColors.primary));
            }
            // oldest month first (January on top), year by year: "YYYY-MM" sorts in calendar order
            final months = widget.controller.accountMonths.toList()
              ..sort((a, b) => a.monthKey.compareTo(b.monthKey));
            return RefreshIndicator(
              onRefresh: () => widget.controller.loadAccountMonths(widget.account, silent: true),
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  _buildTopUploadCard(isDe),
                  Text(
                    isDe
                        ? 'Tippen Sie auf einen Monat, um Auszug und Belege zu sehen.'
                        : 'Tap a month to see statement and receipts.',
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5),
                  ),
                  const SizedBox(height: 12),
                  if (months.isEmpty)
                    Container(
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Text(
                        isDe ? 'Noch keine Uploads für dieses Konto.' : 'No uploads for this account yet.',
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: AppColors.textSecondary),
                      ),
                    )
                  else
                    for (final m in months)
                      BankMonthAccordionWidget(
                        // stable key: the opened month and typed answers survive a data refresh
                        key: ValueKey('bank-month-${m.monthKey}'),
                        month: m,
                        isDe: isDe,
                        onUploadForMonth: () {
                          final parts = m.monthKey.split('-');
                          final yr = int.tryParse(parts.first) ?? DateTime.now().year;
                          final mo = parts.length > 1 ? (int.tryParse(parts[1]) ?? DateTime.now().month) : DateTime.now().month;
                          return showBankUploadFlowSheet(
                            context: context,
                            controller: widget.controller,
                            account: widget.account,
                            month: mo,
                            year: yr,
                            isDe: isDe,
                          );
                        },
                        onUploadStatement: () {
                          final parts = m.monthKey.split('-');
                          final yr = int.tryParse(parts.first) ?? DateTime.now().year;
                          final mo = parts.length > 1 ? (int.tryParse(parts[1]) ?? DateTime.now().month) : DateTime.now().month;
                          return showBankUploadFlowSheet(
                            context: context,
                            controller: widget.controller,
                            account: widget.account,
                            month: mo,
                            year: yr,
                            isDe: isDe,
                            forcedType: 'statement',
                          );
                        },
                        onUploadReceipt: () {
                          final parts = m.monthKey.split('-');
                          final yr = int.tryParse(parts.first) ?? DateTime.now().year;
                          final mo = parts.length > 1 ? (int.tryParse(parts[1]) ?? DateTime.now().month) : DateTime.now().month;
                          return showBankUploadFlowSheet(
                            context: context,
                            controller: widget.controller,
                            account: widget.account,
                            month: mo,
                            year: yr,
                            isDe: isDe,
                            forcedType: 'receipt',
                          );
                        },
                        onAnswerItem: (entry) => _showAnswerDialog(m, entry, isDe),
                        onViewDocument: (docId, filename) {
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => DocumentViewerScreen(
                                document: DocumentItem(
                                  id: docId,
                                  originalFilename: filename,
                                  category: '01_FiBu',
                                  sectionName: isDe ? 'Finanzbuchhaltung' : 'Bookkeeping',
                                  date: m.monthKey,
                                  status: 'PROCESSED',
                                  sizeBytes: 0,
                                ),
                              ),
                            ),
                          );
                        },
                        onSendQuestionAnswer: (entry, text, {String? documentId}) async {
                          final res = await ApiService.answerBankPaperworkQuestion(
                            clientId: widget.controller.clientId,
                            monthKey: m.monthKey,
                            lineKey: (entry.lineKey != null && entry.lineKey!.isNotEmpty) ? entry.lineKey! : entry.id,
                            text: text,
                            documentId: documentId,
                          );
                          if (res['ok'] == true) {
                            await widget.controller.loadAccountMonths(widget.account, silent: true);
                            return true;
                          }
                          return false;
                        },
                      ),
                  const SizedBox(height: 12),
                  Text(
                    isDe
                        ? 'Konto ändern oder löschen? Das erledigt FinTax – schreiben Sie uns einfach.'
                        : 'Change or delete an account? FinTax does that – just let us know.',
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                  ),
                ],
              ),
            );
          }),
        );
      },
    );
  }
}

class _DashedBorderPainter extends CustomPainter {
  final Color color;
  final double radius;

  _DashedBorderPainter({required this.color, required this.radius});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.3
      ..style = PaintingStyle.stroke;
    final path = Path()
      ..addRRect(RRect.fromRectAndRadius(Offset.zero & size, Radius.circular(radius)));

    const dash = 6.0;
    const gap = 4.0;
    for (final metric in path.computeMetrics()) {
      var distance = 0.0;
      while (distance < metric.length) {
        canvas.drawPath(metric.extractPath(distance, distance + dash), paint);
        distance += dash + gap;
      }
    }
  }

  @override
  bool shouldRepaint(_DashedBorderPainter old) => old.color != color || old.radius != radius;
}
