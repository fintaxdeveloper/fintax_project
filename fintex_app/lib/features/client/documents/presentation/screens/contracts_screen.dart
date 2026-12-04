import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/contract_model.dart';
import '../../../../../services/api_service.dart';
import '../widgets/contract_card.dart';
import 'add_contract_screen.dart';
import 'contract_detail_screen.dart';

class ContractsScreen extends StatefulWidget {
  final UserModel user;
  const ContractsScreen({super.key, required this.user});

  @override
  State<ContractsScreen> createState() => _ContractsScreenState();
}

class _ContractsScreenState extends State<ContractsScreen> {
  bool _isLoading = true;
  String? _error;
  ContractsSummary? _summary;

  @override
  void initState() {
    super.initState();
    _fetchContracts();
  }

  Future<void> _fetchContracts() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      var summary = await ApiService.getContractsSummary(clientId: widget.user.id);
      if (summary == null || summary.activeContracts.isEmpty) {
        summary = await ApiService.seedDemoContracts(clientId: widget.user.id);
      }

      if (mounted) {
        setState(() {
          _summary = summary;
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _isLoading = false;
        });
      }
    }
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
                // Top App Bar with back button and DE | EN toggle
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

                // Main body
                Expanded(
                  child: _isLoading
                      ? const Center(
                          child: CircularProgressIndicator(color: AppColors.emeraldIcon),
                        )
                      : _error != null
                          ? Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    const Icon(Icons.error_outline_rounded, color: AppColors.error, size: 40),
                                    const SizedBox(height: 12),
                                    Text(
                                      _error!,
                                      textAlign: TextAlign.center,
                                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
                                    ),
                                    const SizedBox(height: 16),
                                    ElevatedButton(
                                      onPressed: _fetchContracts,
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: AppColors.primary,
                                        foregroundColor: Colors.white,
                                      ),
                                      child: Text(isDe ? 'Wiederholen' : 'Retry'),
                                    ),
                                  ],
                                ),
                              ),
                            )
                          : RefreshIndicator(
                              onRefresh: _fetchContracts,
                              color: AppColors.emeraldIcon,
                              child: ListView(
                                physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
                                padding: const EdgeInsets.symmetric(horizontal: 16),
                                children: [
                                  // Action needed banner (if any active contract has notice deadline soon)
                                  if ((_summary?.actionNeededCount ?? 0) > 0) ...[
                                    GestureDetector(
                                      onTap: () {
                                        final first = _summary!.actionNeeded.first;
                                        _openDetail(first);
                                      },
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                                        decoration: BoxDecoration(
                                          color: const Color(0xFF451A03).withValues(alpha: 0.6),
                                          borderRadius: BorderRadius.circular(18),
                                          border: Border.all(color: const Color(0xFFD97706)),
                                        ),
                                        child: Row(
                                          children: [
                                            const Icon(Icons.notifications_active_rounded, color: Color(0xFFFBBF24), size: 20),
                                            const SizedBox(width: 10),
                                            Expanded(
                                              child: Text(
                                                isDe ? 'Handlung erforderlich' : 'Action needed',
                                                style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                                              ),
                                            ),
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFD97706),
                                                borderRadius: BorderRadius.circular(12),
                                              ),
                                              child: Text(
                                                '${_summary!.actionNeededCount}',
                                                style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w900),
                                              ),
                                            ),
                                            const SizedBox(width: 8),
                                            const Icon(Icons.chevron_right_rounded, color: Colors.white70, size: 20),
                                          ],
                                        ),
                                      ),
                                    ),
                                    const SizedBox(height: 14),
                                  ],

                                  // Subtitle description note
                                  Text(
                                    isDe
                                        ? 'Alle laufenden Verträge Ihres Unternehmens an einem Ort. Ihr FinTax-Buchhaltungsteam sieht sie ebenfalls.'
                                        : "All your company's running contracts in one place. Your FinTax bookkeeping team sees them too.",
                                    style: const TextStyle(
                                      color: AppColors.textSecondary,
                                      fontSize: 13,
                                      height: 1.35,
                                    ),
                                  ),
                                  const SizedBox(height: 16),

                                  // Running costs per month (Green Card)
                                  Container(
                                    padding: const EdgeInsets.all(20),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFF10B981),
                                      borderRadius: BorderRadius.circular(20),
                                      boxShadow: [
                                        BoxShadow(
                                          color: const Color(0xFF10B981).withValues(alpha: 0.25),
                                          blurRadius: 16,
                                          offset: const Offset(0, 4),
                                        ),
                                      ],
                                    ),
                                    child: Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              isDe ? 'Laufende Kosten pro Monat' : 'Running costs per month',
                                              style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                                            ),
                                            const SizedBox(height: 4),
                                            Text(
                                              isDe
                                                  ? '${_summary?.activeContractsCount ?? 0} Verträge'
                                                  : '${_summary?.activeContractsCount ?? 0} contracts',
                                              style: const TextStyle(color: Colors.white70, fontSize: 12.5, fontWeight: FontWeight.w600),
                                            ),
                                          ],
                                        ),
                                        Text(
                                          '${(_summary?.runningCostsPerMonth ?? 0.0).toStringAsFixed(2)} €',
                                          style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(height: 18),

                                  // Add contract card button
                                  GestureDetector(
                                    onTap: () async {
                                      final added = await Navigator.push<bool>(
                                        context,
                                        MaterialPageRoute(builder: (_) => AddContractScreen(user: widget.user)),
                                      );
                                      if (added == true) {
                                        _fetchContracts();
                                      }
                                    },
                                    child: Container(
                                      padding: const EdgeInsets.all(16),
                                      decoration: BoxDecoration(
                                        color: AppColors.surface,
                                        borderRadius: BorderRadius.circular(20),
                                        border: Border.all(color: const Color(0xFF059669), width: 1.5),
                                      ),
                                      child: Row(
                                        children: [
                                          Container(
                                            width: 44,
                                            height: 44,
                                            decoration: BoxDecoration(
                                              color: const Color(0xFF064E3B),
                                              borderRadius: BorderRadius.circular(14),
                                            ),
                                            child: const Icon(Icons.camera_alt_rounded, color: Color(0xFF34D399), size: 22),
                                          ),
                                          const SizedBox(width: 14),
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment: CrossAxisAlignment.start,
                                              children: [
                                                Text(
                                                  isDe ? 'Vertrag hinzufügen' : 'Add contract',
                                                  style: const TextStyle(
                                                    color: AppColors.textPrimary,
                                                    fontSize: 15.5,
                                                    fontWeight: FontWeight.w800,
                                                  ),
                                                ),
                                                const SizedBox(height: 2),
                                                Text(
                                                  isDe ? 'Foto oder PDF, wir lesen die wichtigsten Details' : 'Photo or PDF, we read the key details',
                                                  style: const TextStyle(
                                                    color: AppColors.textSecondary,
                                                    fontSize: 12,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                          const Icon(Icons.chevron_right_rounded, color: AppColors.textSecondary, size: 22),
                                        ],
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 20),

                                  // List of Active Contracts
                                  ...(_summary?.activeContracts ?? []).map((ctr) {
                                    final subtitle = '${ctr.category} • ${ctr.getFormattedAmount(isDe)}';
                                    return GestureDetector(
                                      onTap: () => _openDetail(ctr),
                                      child: ContractCardWidget(
                                        title: ctr.title,
                                        subtitle: subtitle,
                                        badgeText: ctr.noticeDeadlineSoon ? (isDe ? 'Kündigungsfrist bald' : 'Notice deadline soon') : null,
                                        badgeColor: ctr.isUrgentCancel ? const Color(0xFFDC2626) : const Color(0xFFD97706),
                                        cancelDate: ctr.noticeDeadlineSoon ? ctr.cancelByDate : null,
                                        isDe: isDe,
                                      ),
                                    );
                                  }),

                                  // Ended contracts section
                                  if ((_summary?.endedContracts.length ?? 0) > 0) ...[
                                    const SizedBox(height: 16),
                                    Text(
                                      isDe ? 'Beendete Verträge' : 'Ended contracts',
                                      style: const TextStyle(
                                        color: AppColors.textSecondary,
                                        fontSize: 14,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    const SizedBox(height: 12),
                                    ..._summary!.endedContracts.map((ctr) {
                                      final subtitle = '${ctr.category} • ${ctr.getFormattedAmount(isDe)}';
                                      return GestureDetector(
                                        onTap: () => _openDetail(ctr),
                                        child: ContractCardWidget(
                                          title: ctr.title,
                                          subtitle: subtitle,
                                          badgeText: isDe ? 'Beendet' : 'Ended',
                                          badgeColor: AppColors.textTertiary,
                                          isEnded: true,
                                          isDe: isDe,
                                        ),
                                      );
                                    }),
                                  ],

                                  const SizedBox(height: 20),

                                  // Explanatory footer
                                  Text(
                                    isDe
                                        ? 'Arbeitsverträge gehören in die Personalakte, Satzungen in die Firmendetails. Verträge werden nicht gelöscht.'
                                        : 'Employment contracts go to the employee file, the articles of association to company details. Contracts are never deleted.',
                                    style: const TextStyle(
                                      color: AppColors.textSecondary,
                                      fontSize: 12,
                                      height: 1.35,
                                    ),
                                  ),
                                  const SizedBox(height: 16),

                                  // Demo seed link
                                  GestureDetector(
                                    onTap: () async {
                                      await ApiService.seedDemoContracts(clientId: widget.user.id);
                                      _fetchContracts();
                                      if (mounted) {
                                        AppSnackbar.success(context, isDe ? 'Demo-Verträge wiederhergestellt' : 'Demo contracts restored');
                                      }
                                    },
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(vertical: 8),
                                      child: Text(
                                        isDe ? 'Demo: Standard-Verträge laden' : 'Demo: reload standard contracts',
                                        style: const TextStyle(
                                          color: Color(0xFF38BDF8),
                                          fontSize: 13,
                                          fontWeight: FontWeight.w700,
                                          decoration: TextDecoration.underline,
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 32),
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

  void _openDetail(ContractModel ctr) async {
    final updated = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => ContractDetailScreen(
          user: widget.user,
          contract: ctr,
        ),
      ),
    );
    if (updated == true) {
      _fetchContracts();
    }
  }
}
