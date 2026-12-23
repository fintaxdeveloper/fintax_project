import 'package:flutter/material.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../../../core/widgets/app_snackbar.dart';
import '../../models/bank_model.dart';

class BankMonthAccordionWidget extends StatefulWidget {
  final BankMonthModel month;
  final bool isDe;
  final Future<String?> Function() onUploadForMonth;
  final Future<String?> Function()? onUploadStatement;
  final Future<String?> Function()? onUploadReceipt;
  final void Function(BankEntryModel entry) onAnswerItem;
  final Future<bool> Function(BankEntryModel entry, String text, {String? documentId})? onSendQuestionAnswer;
  final void Function(String documentId, String filename)? onViewDocument;

  const BankMonthAccordionWidget({
    super.key,
    required this.month,
    required this.isDe,
    required this.onUploadForMonth,
    this.onUploadStatement,
    this.onUploadReceipt,
    required this.onAnswerItem,
    this.onSendQuestionAnswer,
    this.onViewDocument,
  });

  @override
  State<BankMonthAccordionWidget> createState() => _BankMonthAccordionWidgetState();
}

class _BankMonthAccordionWidgetState extends State<BankMonthAccordionWidget> {
  bool _expanded = false;
  int _tab = 0; // 0 = Statement, 1 = Receipts
  final Map<String, TextEditingController> _answerControllers = {};
  final Set<String> _sendingIds = {};
  final Set<String> _sentIds = {};

  @override
  void dispose() {
    for (final c in _answerControllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _controllerFor(String id) =>
      _answerControllers.putIfAbsent(id, () => TextEditingController());

  @override
  Widget build(BuildContext context) {
    final m = widget.month;
    final de = widget.isDe;
    final hasStmt = m.statementPdf != null && m.statementPdf!.isNotEmpty;
    final missing = m.missingCount;
    final problems = m.problemCount;

    String chipText;
    Color chipBg;
    Color chipFg;
    if (m.csvGenerated) {
      chipText = de ? 'Abgeschlossen' : 'Closed';
      chipBg = const Color(0xFFE2E8F0);
      chipFg = const Color(0xFF334155);
    } else if (!hasStmt) {
      chipText = de ? 'Auszug fehlt' : 'statement missing';
      chipBg = const Color(0xFFFEF3C7);
      chipFg = const Color(0xFFB45309);
    } else if (missing > 0) {
      chipText = de ? '$missing fehlt' : '$missing missing';
      chipBg = const Color(0xFFFEE2E2);
      chipFg = const Color(0xFFB91C1C);
    } else if (problems > 0) {
      chipText = de ? '$problems prüfen' : '$problems to check';
      chipBg = const Color(0xFFFEF3C7);
      chipFg = const Color(0xFFB45309);
    } else {
      chipText = de ? 'vollständig' : 'complete';
      chipBg = const Color(0xFFDCFCE7);
      chipFg = const Color(0xFF15803D);
    }

    final missingEntries = m.entries
        .where((e) => e.status == 'missing' || e.status == 'requested' || e.status == 'answered')
        .toList();
    final problemEntries = m.entries.where((e) => e.status == 'problem').toList();

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          InkWell(
            onTap: () => setState(() => _expanded = !_expanded),
            borderRadius: BorderRadius.circular(16),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          de ? m.labelDe : m.labelEn,
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          '${hasStmt ? (de ? 'Kontoauszug ✓' : 'Statement ✓') : (de ? 'Kontoauszug fehlt' : 'statement missing')} · ${de ? 'Belege' : 'Receipts'}: ${m.receipts.length}',
                          style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(color: chipBg, borderRadius: BorderRadius.circular(999)),
                    child: Text(chipText, style: TextStyle(color: chipFg, fontSize: 11.5, fontWeight: FontWeight.w700)),
                  ),
                  const SizedBox(width: 6),
                  Icon(_expanded ? Icons.keyboard_arrow_up_rounded : Icons.keyboard_arrow_down_rounded, color: AppColors.textTertiary),
                ],
              ),
            ),
          ),
          if (_expanded) ...[
            const Divider(height: 1, color: AppColors.borderLight),
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Upload buttons first, above the Statement | Receipts tabs
                  if (m.csvGenerated)
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: const Color(0xFFF1F5F9), borderRadius: BorderRadius.circular(10)),
                      child: Text(
                        de
                            ? 'Monat abgeschlossen (Agenda CSV erstellt). Ergänzungen bitte mit FinTax absprechen.'
                            : 'Closed month (office generated Agenda CSV). Please agree any additions with FinTax.',
                        style: const TextStyle(fontSize: 12, color: AppColors.textSecondary, fontWeight: FontWeight.w600),
                      ),
                    )
                  else
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton.icon(
                            onPressed: () async {
                              await (widget.onUploadStatement ?? widget.onUploadForMonth)();
                            },
                            icon: const Icon(Icons.account_balance_wallet_outlined, size: 16),
                            label: Text(
                              de ? 'Kontoauszug' : 'Bank Statement',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                            ),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: AppColors.primary,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 8),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () async {
                              await (widget.onUploadReceipt ?? widget.onUploadForMonth)();
                            },
                            icon: const Icon(Icons.receipt_long_rounded, size: 16),
                            label: Text(
                              de ? 'Beleg hochladen' : 'Add Receipt',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                            ),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: AppColors.primary,
                              side: const BorderSide(color: AppColors.primary),
                              padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 8),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                      ],
                    ),
                  const SizedBox(height: 12),
                  // View statement / receipts first, right under the month name
                  // Tabs: Statement | Receipts
                  Container(
                    padding: const EdgeInsets.all(3),
                    decoration: BoxDecoration(
                      color: AppColors.background,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: AppColors.borderLight),
                    ),
                    child: Row(
                      children: [
                        _tabBtn(de ? 'Kontoauszug' : 'Statement', 0),
                        _tabBtn('${de ? 'Belege' : 'Receipts'} (${m.receipts.length})', 1),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (_tab == 0) ...[
                    if (hasStmt)
                      Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0FDF4),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFBBF7D0)),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.description_rounded, size: 16, color: Color(0xFF15803D)),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                m.statementPdf!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF15803D)),
                              ),
                            ),
                            if (m.statementProcessingStatus != null) ...[
                              const SizedBox(width: 6),
                              _processingChip(m.statementProcessingStatus!, m.statementProcessingError, de),
                            ],
                            if (m.statementDocumentId != null &&
                                m.statementDocumentId!.isNotEmpty &&
                                widget.onViewDocument != null) ...[
                              const SizedBox(width: 8),
                              OutlinedButton(
                                onPressed: () => widget.onViewDocument!(m.statementDocumentId!, m.statementPdf!),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: const Color(0xFF15803D),
                                  side: const BorderSide(color: Color(0xFF86EFAC)),
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                  minimumSize: const Size(0, 28),
                                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                                ),
                                child: Text(
                                  de ? 'Ansehen' : 'View',
                                  style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    // the client only views the statement file here; the booking lines are not listed in the app
                  ] else ...[
                    // the uploaded receipt PDF(s) of this month – open the whole file, like the statement
                    for (final f in _receiptFiles(m.receipts)) _receiptFileCard(f.key, f.value, de),
                    if (m.receipts.isNotEmpty) const SizedBox(height: 4),
                    for (final r in m.receipts) _buildReceiptRow(r),
                  ],
                  const SizedBox(height: 12),
                  // AI Check Summary
                  if (!hasStmt)
                    Text(
                      de
                          ? 'Für diesen Monat wurde noch kein Kontoauszug hochgeladen. Die Prüfung startet automatisch danach.'
                          : 'No statement uploaded for this month yet. The check starts once it is there.',
                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5),
                    )
                  else
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: AppColors.borderLight),
                      ),
                      child: Text(
                        '${m.entries.length} ${de ? 'Buchungen' : 'transactions'} · ${m.matchedCount} ${de ? 'mit Beleg' : 'with receipt'} · ${missingEntries.length} ${de ? 'offen' : 'missing'}',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.textPrimary),
                      ),
                    ),

                  if (missingEntries.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Text(
                      de ? 'Beleg fehlt für diese Buchungen:' : 'Receipt missing for these transactions:',
                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: Color(0xFFB91C1C)),
                    ),
                    const SizedBox(height: 6),
                    for (final e in missingEntries) _buildActionRow(e, isProblem: false),
                  ],

                  if (problemEntries.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Text(
                      de ? 'Bitte diese Belege korrigieren:' : 'Please correct these receipts:',
                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: Color(0xFFB45309)),
                    ),
                    const SizedBox(height: 6),
                    for (final e in problemEntries) _buildActionRow(e, isProblem: true),
                  ],


                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// Distinct uploaded receipt files of the month: documentId -> file name (in list order).
  List<MapEntry<String, String>> _receiptFiles(List<BankReceiptModel> receipts) {
    final seen = <String, String>{};
    for (final r in receipts) {
      final id = r.documentId;
      if (id == null || id.isEmpty || seen.containsKey(id)) continue;
      seen[id] = r.filename;
    }
    return seen.entries.toList();
  }

  Widget _receiptFileCard(String documentId, String filename, bool de) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: const Color(0xFFF0FDF4),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: const Color(0xFFBBF7D0)),
      ),
      child: Row(
        children: [
          const Icon(Icons.picture_as_pdf_rounded, size: 16, color: Color(0xFF15803D)),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              filename,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF15803D)),
            ),
          ),
          if (widget.onViewDocument != null) ...[
            const SizedBox(width: 8),
            OutlinedButton(
              onPressed: () => widget.onViewDocument!(documentId, filename),
              style: OutlinedButton.styleFrom(
                foregroundColor: const Color(0xFF15803D),
                side: const BorderSide(color: Color(0xFF86EFAC)),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                minimumSize: const Size(0, 28),
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
              child: Text(
                de ? 'PDF ansehen' : 'View PDF',
                style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _tabBtn(String label, int idx) {
    final active = _tab == idx;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _tab = idx),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            color: active ? AppColors.primary : Colors.transparent,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Text(
            label,
            textAlign: TextAlign.center,
            style: TextStyle(color: active ? Colors.white : AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.w700),
          ),
        ),
      ),
    );
  }

  Widget _buildActionRow(BankEntryModel e, {required bool isProblem}) {
    final de = widget.isDe;
    final isAnswered = e.status == 'answered' || _sentIds.contains(e.id);
    final isRequested = !isAnswered && (e.status == 'requested' || (e.requestedAt != null && e.requestedAt!.isNotEmpty));
    final isSending = _sendingIds.contains(e.id);
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: isAnswered
            ? const Color(0xFFF0FDF4)
            : (isProblem ? const Color(0xFFFFFBEB) : const Color(0xFFFEF2F2)),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: isAnswered
              ? const Color(0xFFBBF7D0)
              : (isProblem ? const Color(0xFFFDE68A) : const Color(0xFFFECACA)),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '${e.date} · ${e.text}',
                  style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.textPrimary),
                ),
              ),
              Text(
                '${e.amount.toStringAsFixed(2)} €',
                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
              ),
            ],
          ),
          if (isRequested || (isAnswered && e.fintaxQuery != null && e.fintaxQuery!.trim().isNotEmpty))
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                (e.fintaxQuery != null && e.fintaxQuery!.trim().isNotEmpty)
                    ? '${de ? 'Von FinTax angefragt' : 'Requested by FinTax'}: ${e.fintaxQuery}'
                    : (de ? 'Von FinTax angefragt' : 'Requested by FinTax'),
                style: TextStyle(
                  fontSize: 11,
                  color: isAnswered ? const Color(0xFF166534) : const Color(0xFFB45309),
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          if (isAnswered)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                de ? 'Antwort gesendet' : 'Answer sent',
                style: const TextStyle(fontSize: 11.5, color: Color(0xFF166534), fontWeight: FontWeight.w800),
              ),
            ),
          if (e.clientAnswer != null && e.clientAnswer!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                '${de ? 'Antwort' : 'Answer'}: ${e.clientAnswer}',
                style: const TextStyle(fontSize: 11, color: AppColors.primary, fontWeight: FontWeight.w700),
              ),
            ),
          if (!widget.month.csvGenerated && !isAnswered) ...[
            if (isRequested && widget.onSendQuestionAnswer != null) ...[
              const SizedBox(height: 8),
              TextField(
                controller: _controllerFor(e.id),
                minLines: 1,
                maxLines: 2,
                style: const TextStyle(fontSize: 12),
                decoration: InputDecoration(
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  hintText: de ? 'Kurze Antwort eingeben...' : 'Enter short answer...',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                ),
              ),
            ],
            const SizedBox(height: 6),
            Row(
              children: [
                OutlinedButton(
                  onPressed: isSending
                      ? null
                      : () async {
                          final docId = await widget.onUploadForMonth();
                          if (isRequested && docId != null && docId.isNotEmpty && widget.onSendQuestionAnswer != null) {
                            final txt = _controllerFor(e.id).text.trim();
                            if (!mounted) return;
                            FocusManager.instance.primaryFocus?.unfocus();
                            setState(() => _sendingIds.add(e.id));
                            bool ok = false;
                            try {
                              ok = await widget.onSendQuestionAnswer!(e, txt, documentId: docId);
                            } catch (_) {
                              ok = false;
                            }
                            if (!mounted) return;
                            setState(() {
                              _sendingIds.remove(e.id);
                              if (ok) _sentIds.add(e.id);
                            });
                          }
                        },
                  child: Text(
                    isProblem ? (de ? 'Erneut hochladen' : 'Upload again') : (de ? 'Beleg hochladen' : 'Upload receipt'),
                    style: const TextStyle(fontSize: 11),
                  ),
                ),
                const SizedBox(width: 8),
                if (isRequested && widget.onSendQuestionAnswer != null)
                  ElevatedButton(
                    onPressed: isSending
                        ? null
                        : () async {
                            final txt = _controllerFor(e.id).text.trim();
                            if (txt.isEmpty) return;
                            // close the keyboard first: a focused TextField that disappears during the refresh crashes
                            FocusManager.instance.primaryFocus?.unfocus();
                            setState(() => _sendingIds.add(e.id));
                            bool ok = false;
                            try {
                              ok = await widget.onSendQuestionAnswer!(e, txt);
                            } catch (_) {
                              ok = false;
                            }
                            if (!mounted) return;
                            setState(() {
                              _sendingIds.remove(e.id);
                              if (ok) _sentIds.add(e.id);
                            });
                            if (ok) {
                              AppSnackbar.success(context, de ? 'Antwort gesendet' : 'Answer sent');
                            } else {
                              AppSnackbar.error(context, de ? 'Senden fehlgeschlagen – bitte erneut versuchen' : 'Sending failed – please try again');
                            }
                          },
                    child: isSending
                        ? Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                              ),
                              const SizedBox(width: 8),
                              Text(de ? 'Sende...' : 'Sending...', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                            ],
                          )
                        : Text(
                            de ? 'Antwort senden' : 'Send answer',
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                          ),
                  )
                else
                  TextButton(
                    onPressed: () => widget.onAnswerItem(e),
                    child: Text(de ? 'Antworten' : 'Answer', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _processingChip(String status, String? errorReason, bool de) {
    final isProc = status == 'processing';
    final isFail = status == 'failed';
    final bg = isProc
        ? const Color(0xFFFEF3C7)
        : (isFail ? const Color(0xFFFEE2E2) : const Color(0xFFDCFCE7));
    final fg = isProc
        ? const Color(0xFFB45309)
        : (isFail ? const Color(0xFFB91C1C) : const Color(0xFF15803D));
    final label = isProc
        ? (de ? 'Wird gelesen…' : 'Reading…')
        : isFail
            ? (de
                ? 'Nicht lesbar – bitte neu hochladen${errorReason != null && errorReason.isNotEmpty ? ' ($errorReason)' : ''}'
                : 'Unreadable – please re-upload${errorReason != null && errorReason.isNotEmpty ? ' ($errorReason)' : ''}')
            : (de ? 'Gelesen ✓' : 'Read ✓');
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Text(label, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: fg)),
    );
  }

  Widget _buildReceiptRow(BankReceiptModel r) {
    final isProblem = r.status == 'problem';
    final de = widget.isDe;
    final canView = r.documentId != null && r.documentId!.isNotEmpty && widget.onViewDocument != null;
    return InkWell(
      borderRadius: BorderRadius.circular(8),
      onTap: canView ? () => widget.onViewDocument!(r.documentId!, r.filename) : null,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 5, horizontal: 2),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  isProblem ? Icons.warning_amber_rounded : Icons.receipt_long_rounded,
                  size: 16,
                  color: isProblem ? const Color(0xFFB45309) : AppColors.blueIcon,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    '${r.date} · ${r.filename}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ),
                Text('${r.amount.toStringAsFixed(2)} €', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                if (canView) ...[
                  const SizedBox(width: 8),
                  OutlinedButton(
                    onPressed: () => widget.onViewDocument!(r.documentId!, r.filename),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.primary,
                      side: const BorderSide(color: AppColors.border),
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                      minimumSize: const Size(0, 26),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                    ),
                    child: Text(
                      de ? 'Ansehen' : 'View',
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                    ),
                  ),
                ],
              ],
            ),
            if (r.processingStatus != null)
              Padding(
                padding: const EdgeInsets.only(left: 24, top: 3),
                child: _processingChip(r.processingStatus!, r.processingError, de),
              ),
          ],
        ),
      ),
    );
  }
}
