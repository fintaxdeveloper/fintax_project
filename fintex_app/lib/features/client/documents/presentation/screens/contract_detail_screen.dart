import 'package:flutter/material.dart';
import 'package:open_filex/open_filex.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/contract_model.dart';
import '../../../../../services/api_service.dart';

class ContractDetailScreen extends StatefulWidget {
  final UserModel user;
  final ContractModel contract;

  const ContractDetailScreen({
    super.key,
    required this.user,
    required this.contract,
  });

  @override
  State<ContractDetailScreen> createState() => _ContractDetailScreenState();
}

class _ContractDetailScreenState extends State<ContractDetailScreen> {
  late ContractModel _contract;
  bool _isDownloading = false;

  @override
  void initState() {
    super.initState();
    _contract = widget.contract;
  }

  Future<void> _viewDocument(bool isDe) async {
    setState(() => _isDownloading = true);
    try {
      final file = await ApiService.downloadContractDocument(_contract.id, _contract.title);
      if (file != null && await file.exists()) {
        final res = await OpenFilex.open(file.path);
        if (res.type != ResultType.done && mounted) {
          AppSnackbar.info(context, isDe ? 'Vertrag geöffnet: ${file.path}' : 'Document opened: ${file.path}');
        }
      } else {
        if (mounted) {
          AppSnackbar.error(context, isDe ? 'Dokument konnte nicht geladen werden' : 'Could not download document');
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

  void _showReportChangeDialog(bool isDe) {
    final amountController = TextEditingController(text: _contract.amount > 0 ? _contract.amount.toString() : '');
    final notesController = TextEditingController(text: _contract.notes ?? '');
    final runsUntilController = TextEditingController(text: _contract.runsUntil);

    showDialog(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          backgroundColor: const Color(0xFF1E293B),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          title: Text(
            isDe ? 'Vertragsänderung melden' : 'Report Contract Change',
            style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 17),
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  isDe
                      ? 'Melden Sie z.B. einen neuen Betrag oder eine Laufzeitänderung. Der Buchhaltungsstatus wird auf "wird eingerichtet" zurückgesetzt.'
                      : 'Report e.g. a new amount or end date. The bookkeeping status resets to "being set up".',
                  style: const TextStyle(color: Colors.white70, fontSize: 12),
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: amountController,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  style: const TextStyle(color: Colors.white),
                  decoration: InputDecoration(
                    labelText: isDe ? 'Neuer Betrag (€)' : 'New amount (€)',
                    labelStyle: const TextStyle(color: Colors.white60),
                    filled: true,
                    fillColor: const Color(0xFF0F172A),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: runsUntilController,
                  style: const TextStyle(color: Colors.white),
                  decoration: InputDecoration(
                    labelText: isDe ? 'Gültig bis (z.B. 31/12/2027)' : 'Runs until (e.g. 31/12/2027)',
                    labelStyle: const TextStyle(color: Colors.white60),
                    filled: true,
                    fillColor: const Color(0xFF0F172A),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: notesController,
                  maxLines: 2,
                  style: const TextStyle(color: Colors.white),
                  decoration: InputDecoration(
                    labelText: isDe ? 'Hinweis für Buchhaltung' : 'Note for bookkeeping',
                    labelStyle: const TextStyle(color: Colors.white60),
                    filled: true,
                    fillColor: const Color(0xFF0F172A),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(isDe ? 'Abbrechen' : 'Cancel', style: const TextStyle(color: Colors.white60)),
            ),
            ElevatedButton(
              onPressed: () async {
                final newAmount = double.tryParse(amountController.text.trim());
                final updated = await ApiService.reportContractChange(
                  _contract.id,
                  amount: newAmount,
                  runsUntil: runsUntilController.text.trim(),
                  notes: notesController.text.trim(),
                );
                Navigator.pop(ctx);
                if (updated != null) {
                  setState(() => _contract = updated);
                  if (mounted) {
                    AppSnackbar.success(context, isDe ? 'Änderung an FinTax gemeldet' : 'Change reported to FinTax');
                  }
                }
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF10B981),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
              child: Text(isDe ? 'Änderung senden' : 'Send change'),
            ),
          ],
        );
      },
    );
  }

  void _showContractEndedDialog(bool isDe) {
    final endDateController = TextEditingController(text: DateTime.now().toString().substring(0, 10));

    showDialog(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          backgroundColor: const Color(0xFF1E293B),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          title: Text(
            isDe ? 'Vertrag als beendet markieren' : 'Mark Contract as Ended',
            style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 17),
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                isDe
                    ? 'Verträge werden nicht gelöscht, sondern zu "Beendete Verträge" verschoben. Geben Sie das Enddatum an:'
                    : 'Contracts are not deleted, but moved to "Ended contracts". Enter the end date:',
                style: const TextStyle(color: Colors.white70, fontSize: 12),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: endDateController,
                style: const TextStyle(color: Colors.white),
                decoration: InputDecoration(
                  labelText: isDe ? 'Beendet am' : 'Ended on',
                  labelStyle: const TextStyle(color: Colors.white60),
                  filled: true,
                  fillColor: const Color(0xFF0F172A),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(isDe ? 'Abbrechen' : 'Cancel', style: const TextStyle(color: Colors.white60)),
            ),
            ElevatedButton(
              onPressed: () async {
                final updated = await ApiService.endContract(_contract.id, endedDate: endDateController.text.trim());
                Navigator.pop(ctx);
                if (updated != null) {
                  setState(() => _contract = updated);
                  if (mounted) {
                    AppSnackbar.success(context, isDe ? 'Vertrag beendet' : 'Contract ended');
                    Navigator.pop(context, true);
                  }
                }
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFFDC2626),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
              child: Text(isDe ? 'Als beendet speichern' : 'Confirm ended'),
            ),
          ],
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
                        onTap: () => Navigator.pop(context, true),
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
                          isDe ? 'Verträge' : 'Contracts',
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

                // Main Details View
                Expanded(
                  child: ListView(
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    children: [
                      Text(
                        _contract.category,
                        style: const TextStyle(
                          color: Color(0xFF38BDF8),
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        _contract.title,
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 22,
                          fontWeight: FontWeight.w900,
                          height: 1.2,
                        ),
                      ),
                      const SizedBox(height: 14),

                      // Notice warning banner on top if cancel-by date is near
                      if (_contract.noticeDeadlineSoon) ...[
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: _contract.isUrgentCancel
                                ? const Color(0xFF7F1D1D).withValues(alpha: 0.65)
                                : const Color(0xFF78350F).withValues(alpha: 0.65),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: _contract.isUrgentCancel ? const Color(0xFFDC2626) : const Color(0xFFD97706),
                            ),
                          ),
                          child: Text(
                            _contract.getCancelBadge(isDe),
                            style: TextStyle(
                              color: _contract.isUrgentCancel ? const Color(0xFFFCA5A5) : const Color(0xFFFDE68A),
                              fontSize: 13.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        const SizedBox(height: 18),
                      ],

                      // Contract Table Card
                      Container(
                        padding: const EdgeInsets.all(18),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          children: [
                            _detailRow(
                              isDe ? 'Betrag' : 'Amount',
                              _contract.getFormattedAmount(isDe),
                            ),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(isDe ? 'Beginn' : 'Start', _contract.startDate),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(isDe ? 'Gültig bis' : 'Runs until', _contract.runsUntil),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(isDe ? 'Kündigungsfrist' : 'Notice period', _contract.noticePeriod),
                          ],
                        ),
                      ),
                      const SizedBox(height: 20),

                      // View document button
                      OutlinedButton(
                        onPressed: _isDownloading ? null : () => _viewDocument(isDe),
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
                                    isDe ? 'Dokument anzeigen' : 'View document',
                                    style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: Color(0xFF10B981)),
                                  ),
                                ],
                              ),
                      ),
                      const SizedBox(height: 24),

                      // For your bookkeeping section
                      Text(
                        isDe ? 'Für Ihre Buchhaltung' : 'For your bookkeeping',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                        decoration: BoxDecoration(
                          color: _contract.isBookkeepingSetUp
                              ? const Color(0xFF064E3B).withValues(alpha: 0.6)
                              : const Color(0xFF78350F).withValues(alpha: 0.6),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(
                            color: _contract.isBookkeepingSetUp ? const Color(0xFF10B981) : const Color(0xFFD97706),
                          ),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              _contract.isBookkeepingSetUp ? Icons.check_circle_rounded : Icons.pending_actions_rounded,
                              color: _contract.isBookkeepingSetUp ? const Color(0xFF34D399) : const Color(0xFFFBBF24),
                              size: 20,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                _contract.isBookkeepingSetUp
                                    ? (isDe ? 'Wiederkehrende Buchung eingerichtet' : 'Recurring booking set up')
                                    : (isDe ? 'Wird von FinTax eingerichtet' : 'Being set up by FinTax'),
                                style: TextStyle(
                                  color: _contract.isBookkeepingSetUp ? const Color(0xFFA7F3D0) : const Color(0xFFFDE68A),
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 24),

                      // Action buttons: Report change & Contract ended
                      if (!_contract.isEnded) ...[
                        Row(
                          children: [
                            Expanded(
                              child: ElevatedButton(
                                onPressed: () => _showReportChangeDialog(isDe),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFF1E293B),
                                  foregroundColor: Colors.white,
                                  elevation: 0,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                  padding: const EdgeInsets.symmetric(vertical: 16),
                                ),
                                child: Text(
                                  isDe ? 'Änderung melden' : 'Report change',
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: ElevatedButton(
                                onPressed: () => _showContractEndedDialog(isDe),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFFDC2626),
                                  foregroundColor: Colors.white,
                                  elevation: 0,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                  padding: const EdgeInsets.symmetric(vertical: 16),
                                ),
                                child: Text(
                                  isDe ? 'Vertrag beendet' : 'Contract ended',
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 20),
                      ],

                      // Bottom GoBD note
                      Text(
                        isDe
                            ? 'Verträge werden nicht gelöscht. Wenn ein Vertrag endet, melden Sie dies bitte hier.'
                            : 'Contracts are not deleted. When a contract ends, please report it.',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12,
                          height: 1.35,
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
