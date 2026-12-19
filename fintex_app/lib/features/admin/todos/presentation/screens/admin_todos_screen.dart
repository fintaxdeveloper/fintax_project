import 'package:flutter/material.dart';

import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_loading_widget.dart';
import '../../../../../localization.dart';
import '../../../../../services/api_service.dart';
import '../../models/admin_todo_model.dart';
import 'admin_client_todo_screen.dart';

class AdminTodosScreen extends StatefulWidget {
  const AdminTodosScreen({super.key});

  @override
  State<AdminTodosScreen> createState() => _AdminTodosScreenState();
}

class _AdminTodosScreenState extends State<AdminTodosScreen> {
  String _viewMode = 'by_client'; // 'by_client' | 'by_deadline'
  String _filterMode = 'all_open'; // 'overdue' | 'next_14_days' | 'all_open'
  bool _loading = true;
  AllClientsTodosModel? _data;

  @override
  void initState() {
    super.initState();
    _loadTodos();
  }

  Future<void> _loadTodos() async {
    setState(() => _loading = true);
    final res = await ApiService.getAdminTodos(filter: _filterMode);
    if (!mounted) return;
    setState(() {
      _data = res;
      _loading = false;
    });
  }

  Future<void> _openClientTodos({
    required String clientId,
    required String clientNumber,
    required String clientName,
    required bool isDe,
  }) async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => AdminClientTodoScreen(
          clientId: clientId,
          clientNumber: clientNumber,
          clientName: clientName,
          isDe: isDe,
        ),
      ),
    );
    _loadTodos();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final data = _data;

        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.surface,
            elevation: 0,
            scrolledUnderElevation: 0,
            automaticallyImplyLeading: false,
            title: Text(
              isDe ? 'To-dos & Fristen' : 'To-dos & deadlines',
              style: const TextStyle(
                color: AppColors.textPrimary,
                fontSize: 18,
                fontWeight: FontWeight.w900,
              ),
            ),
            actions: [
              IconButton(
                onPressed: _loadTodos,
                icon: const Icon(Icons.refresh_rounded, color: AppColors.textPrimary),
              ),
            ],
            bottom: const PreferredSize(
              preferredSize: Size.fromHeight(1),
              child: Divider(height: 1, color: AppColors.border),
            ),
          ),
          body: RefreshIndicator(
            onRefresh: _loadTodos,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(
                parent: BouncingScrollPhysics(),
              ),
              padding: const EdgeInsets.fromLTRB(14, 14, 14, 28),
              children: [
                // View Toggle + Filter Pills
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // By client / By deadline
                      Container(
                        padding: const EdgeInsets.all(3),
                        decoration: BoxDecoration(
                          color: AppColors.background,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: _viewButton(
                                label: isDe ? 'Nach Mandant' : 'By client',
                                active: _viewMode == 'by_client',
                                onTap: () => setState(() => _viewMode = 'by_client'),
                              ),
                            ),
                            Expanded(
                              child: _viewButton(
                                label: isDe ? 'Nach Frist' : 'By deadline',
                                active: _viewMode == 'by_deadline',
                                onTap: () => setState(() => _viewMode = 'by_deadline'),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 10),

                      // Filter Pills
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        physics: const BouncingScrollPhysics(),
                        child: Row(
                          children: [
                            _filterChip(
                              keyName: 'overdue',
                              label: isDe ? 'Überfällig' : 'Overdue',
                              count: data?.overdueCount ?? 0,
                              badgeBg: const Color(0xFFFEE2E2),
                              badgeFg: const Color(0xFFB91C1C),
                            ),
                            _filterChip(
                              keyName: 'next_14_days',
                              label: isDe ? 'Nächste 14 Tage' : 'Next 14 days',
                              count: data?.within14DaysCount ?? 0,
                              badgeBg: const Color(0xFFFEF3C7),
                              badgeFg: const Color(0xFFB45309),
                            ),
                            _filterChip(
                              keyName: 'all_open',
                              label: isDe ? 'Alle offenen' : 'All open',
                              count: data?.allOpenCount ?? 0,
                              badgeBg: AppColors.border,
                              badgeFg: AppColors.textPrimary,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 12),

                if (_loading && data == null)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 40),
                    child: AppLoadingWidget.center(),
                  )
                else if (data == null)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 40),
                    child: Center(
                      child: Text(
                        isDe ? 'Keine Daten verfügbar' : 'Unable to load deadlines',
                        style: const TextStyle(color: AppColors.textSecondary),
                      ),
                    ),
                  )
                else if (_viewMode == 'by_client') ...[
                  if (data.byClient.isEmpty)
                    _emptyBox(isDe ? 'Keine offenen Fristen' : 'No matching deadlines')
                  else
                    ...data.byClient.map((row) => _buildByClientCard(row, isDe)),
                ] else ...[
                  if (data.byDeadline.isEmpty)
                    _emptyBox(isDe ? 'Keine offenen Aufgaben' : 'No open tasks')
                  else
                    ...data.byDeadline.map((item) => _buildByDeadlineCard(item, isDe)),
                ],
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _viewButton({
    required String label,
    required bool active,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 7),
        decoration: BoxDecoration(
          color: active ? AppColors.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
          boxShadow: active
              ? const [BoxShadow(color: Color(0x0A000000), blurRadius: 4, offset: Offset(0, 1))]
              : null,
        ),
        alignment: Alignment.center,
        child: Text(
          label,
          style: TextStyle(
            color: active ? AppColors.textPrimary : AppColors.textSecondary,
            fontSize: 12.5,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
    );
  }

  Widget _filterChip({
    required String keyName,
    required String label,
    required int count,
    required Color badgeBg,
    required Color badgeFg,
  }) {
    final active = _filterMode == keyName;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: InkWell(
        onTap: () {
          setState(() => _filterMode = keyName);
          _loadTodos();
        },
        borderRadius: BorderRadius.circular(20),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
          decoration: BoxDecoration(
            color: active ? AppColors.textPrimary : AppColors.background,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
              color: active ? AppColors.textPrimary : AppColors.border,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: TextStyle(
                  color: active ? Colors.white : AppColors.textPrimary,
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                decoration: BoxDecoration(
                  color: active ? Colors.white.withValues(alpha: 0.2) : badgeBg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  '$count',
                  style: TextStyle(
                    color: active ? Colors.white : badgeFg,
                    fontSize: 11,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _emptyBox(String msg) {
    return Container(
      padding: const EdgeInsets.all(28),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      alignment: Alignment.center,
      child: Text(
        msg,
        style: const TextStyle(color: AppColors.textSecondary, fontWeight: FontWeight.w700),
      ),
    );
  }

  Widget _buildByClientCard(ClientTodoOverviewRowModel row, bool isDe) {
    final hasOverdue = row.overdueCount > 0;
    final nd = row.nextDeadline;

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: hasOverdue ? const Color(0xFFFEF2F2) : AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: hasOverdue ? const Color(0xFFFCA5A5) : AppColors.border,
          width: hasOverdue ? 1.4 : 1.0,
        ),
      ),
      child: InkWell(
        onTap: () => _openClientTodos(
          clientId: row.clientId,
          clientNumber: row.clientNumber,
          clientName: row.clientName,
          isDe: isDe,
        ),
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: hasOverdue ? const Color(0xFFFEE2E2) : AppColors.primaryLight,
                      borderRadius: BorderRadius.circular(7),
                    ),
                    child: Text(
                      row.clientNumber,
                      style: TextStyle(
                        color: hasOverdue ? const Color(0xFFB91C1C) : AppColors.primary,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      row.clientName,
                      style: TextStyle(
                        color: hasOverdue ? const Color(0xFFB91C1C) : AppColors.textPrimary,
                        fontSize: 14.5,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                  if (hasOverdue)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: const Color(0xFFDC2626),
                        borderRadius: BorderRadius.circular(7),
                      ),
                      child: Text(
                        '${row.overdueCount} ${isDe ? "überf." : "overdue"}',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    )
                  else
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF3C7),
                        borderRadius: BorderRadius.circular(7),
                      ),
                      child: Text(
                        '${row.openCount} ${isDe ? "offen" : "open"}',
                        style: const TextStyle(
                          color: Color(0xFFB45309),
                          fontSize: 10.5,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                ],
              ),
              if (nd != null) ...[
                const SizedBox(height: 8),
                Row(
                  children: [
                    Text(
                      nd.deadlineDisplay,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(width: 6),
                    _dueBadge(nd, isDe),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '· ${isDe ? nd.taskLabelDe : nd.taskLabelEn} (${isDe ? nd.periodLabelDe : nd.periodLabelEn})',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildByDeadlineCard(DeadlineItemFlatModel item, bool isDe) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: item.isOverdue ? const Color(0xFFFEF2F2) : AppColors.surface,
        borderRadius: BorderRadius.circular(15),
        border: Border.all(
          color: item.isOverdue ? const Color(0xFFFCA5A5) : AppColors.border,
        ),
      ),
      child: InkWell(
        onTap: () => _openClientTodos(
          clientId: item.clientId,
          clientNumber: item.clientNumber,
          clientName: item.clientName,
          isDe: isDe,
        ),
        borderRadius: BorderRadius.circular(15),
        child: Padding(
          padding: const EdgeInsets.all(13),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          item.deadlineDisplay,
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        const SizedBox(width: 6),
                        _dueBadge(item, isDe),
                      ],
                    ),
                    const SizedBox(height: 5),
                    Text(
                      '${item.clientNumber} · ${item.clientName}',
                      style: TextStyle(
                        color: item.isOverdue ? const Color(0xFFB91C1C) : AppColors.textPrimary,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    Text(
                      '${isDe ? item.taskLabelDe : item.taskLabelEn} · ${isDe ? item.periodLabelDe : item.periodLabelEn}',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.arrow_forward_ios_rounded, size: 14, color: AppColors.textSecondary),
            ],
          ),
        ),
      ),
    );
  }

  Widget _dueBadge(DeadlineItemFlatModel item, bool isDe) {
    if (item.isOverdue) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(
          color: const Color(0xFFFEE2E2),
          borderRadius: BorderRadius.circular(6),
        ),
        child: Text(
          isDe ? 'überfällig ${item.diffDays.abs()}' : 'overdue ${item.diffDays.abs()}',
          style: const TextStyle(
            color: Color(0xFFB91C1C),
            fontSize: 10.5,
            fontWeight: FontWeight.w800,
          ),
        ),
      );
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: item.isWithin14Days ? const Color(0xFFFEF3C7) : AppColors.background,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        '${item.diffDays} ${isDe ? "Tage" : "Days"}',
        style: TextStyle(
          color: item.isWithin14Days ? const Color(0xFFB45309) : AppColors.textSecondary,
          fontSize: 10.5,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }
}
