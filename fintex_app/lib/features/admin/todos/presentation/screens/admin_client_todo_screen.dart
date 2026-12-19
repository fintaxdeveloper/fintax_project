import 'package:flutter/material.dart';

import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../models/admin_todo_model.dart';

class AdminClientTodoScreen extends StatefulWidget {
  final String clientId;
  final String clientNumber;
  final String clientName;
  final bool isDe;

  const AdminClientTodoScreen({
    super.key,
    required this.clientId,
    required this.clientNumber,
    required this.clientName,
    required this.isDe,
  });

  @override
  State<AdminClientTodoScreen> createState() => _AdminClientTodoScreenState();
}

class _AdminClientTodoScreenState extends State<AdminClientTodoScreen> {
  ClientTodoPageModel? _page;
  bool _loading = true;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _loadPage();
  }

  Future<void> _loadPage() async {
    setState(() => _loading = true);
    final data = await ApiService.getAdminClientTodos(widget.clientId);
    if (!mounted) return;
    setState(() {
      _page = data;
      _loading = false;
    });
  }

  Future<void> _updateConfig(Map<String, dynamic> patch) async {
    setState(() => _saving = true);
    final updated = await ApiService.updateAdminClientTodoConfig(widget.clientId, patch);
    if (!mounted) return;
    setState(() {
      _saving = false;
      if (updated != null) {
        _page = updated;
      }
    });
    if (updated != null) {
      AppSnackbar.success(
        context,
        widget.isDe ? 'Konfiguration gespeichert' : 'Configuration updated',
      );
    } else {
      AppSnackbar.error(context, AppSnackbar.tr('Update failed', 'Aktualisierung fehlgeschlagen'));
    }
  }

  Future<void> _updateCell(String cellKey, String nextStatus) async {
    setState(() => _saving = true);
    final updated = await ApiService.updateAdminClientTodoCell(
      widget.clientId,
      cellKey,
      nextStatus,
    );
    if (!mounted) return;
    setState(() {
      _saving = false;
      if (updated != null) {
        _page = updated;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;
    final p = _page;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        scrolledUnderElevation: 0,
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'To-dos – ${widget.clientName}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: AppColors.textPrimary,
                fontSize: 16,
                fontWeight: FontWeight.w900,
              ),
            ),
            Text(
              'KdNr ${widget.clientNumber}',
              style: const TextStyle(
                color: AppColors.textSecondary,
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
        actions: [
          if (_saving)
            const Padding(
              padding: EdgeInsets.only(right: 16),
              child: Center(
                child: SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ),
            )
          else
            IconButton(
              onPressed: _loadPage,
              icon: const Icon(Icons.refresh_rounded),
            ),
        ],
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1, color: AppColors.border),
        ),
      ),
      body: _loading && p == null
          ? const Center(child: CircularProgressIndicator())
          : p == null
              ? Center(
                  child: Text(
                    isDe ? 'To-dos konnten nicht geladen werden.' : 'Could not load client to-dos.',
                    style: const TextStyle(color: AppColors.textSecondary),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _loadPage,
                  child: ListView(
                    physics: const AlwaysScrollableScrollPhysics(
                      parent: BouncingScrollPhysics(),
                    ),
                    padding: const EdgeInsets.fromLTRB(14, 14, 14, 36),
                    children: [
                      // Summary Badges
                      Row(
                        children: [
                          if (p.overdueCount > 0) ...[
                            _summaryChip(
                              '${p.overdueCount} ${isDe ? "überfällig" : "overdue"}',
                              const Color(0xFFFEE2E2),
                              const Color(0xFFB91C1C),
                            ),
                            const SizedBox(width: 8),
                          ],
                          _summaryChip(
                            '${p.openCount} ${isDe ? "offen" : "open"}',
                            const Color(0xFFFEF3C7),
                            const Color(0xFFB45309),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // Configuration Card
                      _buildConfigCard(p.config, isDe),
                      const SizedBox(height: 14),

                      // Generated Sections
                      ...p.sections.map((sec) => Padding(
                            padding: const EdgeInsets.only(bottom: 14),
                            child: _buildSectionCard(sec, isDe),
                          )),
                    ],
                  ),
                ),
    );
  }

  Widget _summaryChip(String text, Color bg, Color fg) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(9),
      ),
      child: Text(
        text,
        style: TextStyle(
          color: fg,
          fontSize: 12,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }

  Widget _buildConfigCard(ClientTodoConfigModel cfg, bool isDe) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                isDe ? 'Konfiguration' : 'Configuration',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 14.5,
                  fontWeight: FontWeight.w900,
                ),
              ),
              Row(
                children: [
                  Text(
                    isDe ? 'Lohn' : 'Payroll',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(width: 6),
                  SizedBox(
                    height: 28,
                    child: Switch.adaptive(
                      value: cfg.payrollActive,
                      activeTrackColor: const Color(0xFF10B981),
                      onChanged: (v) => _updateConfig({'payroll_active': v}),
                    ),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: _dropdownField(
                  label: isDe ? 'Lohnsteuer' : 'Payroll tax',
                  value: cfg.payrollTaxRhythm,
                  items: {
                    'monthly': isDe ? 'monatlich' : 'monthly',
                    'quarterly': isDe ? 'quartalsweise' : 'quarterly',
                    'yearly': isDe ? 'jährlich' : 'yearly',
                  },
                  onChanged: (v) => _updateConfig({'payroll_tax_rhythm': v}),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _dropdownField(
                  label: isDe ? 'FiBu' : 'Bookkeeping',
                  value: cfg.bookkeepingRhythm,
                  items: {
                    'monthly': isDe ? 'monatlich' : 'monthly',
                    'quarterly': isDe ? 'quartalsweise' : 'quarterly',
                    'yearly': isDe ? 'jährlich' : 'yearly',
                  },
                  onChanged: (v) => _updateConfig({'bookkeeping_rhythm': v}),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: _dropdownField(
                  label: isDe ? 'Rechtsform' : 'Legal form',
                  value: cfg.legalFormType,
                  items: {
                    'corporation': isDe ? 'Kapitalgesellschaft' : 'Corporation',
                    'sole_proprietorship': isDe ? 'Einzelunternehmen' : 'Sole prop.',
                  },
                  onChanged: (v) => _updateConfig({'legal_form_type': v}),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _dropdownField(
                  label: isDe ? 'Start ab' : 'Start from',
                  value: cfg.startMonth,
                  items: _buildStartMonthOptions(cfg.startMonth),
                  onChanged: (v) => _updateConfig({'start_month': v}),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Map<String, String> _buildStartMonthOptions(String currentVal) {
    final now = DateTime.now();
    final map = <String, String>{};
    for (int delta = -12; delta <= 0; delta++) {
      final dt = DateTime(now.year, now.month + delta, 1);
      final k = '${dt.year}-${dt.month.toString().padLeft(2, '0')}';
      map[k] = k;
    }
    if (!map.containsKey(currentVal)) {
      map[currentVal] = currentVal;
    }
    return map;
  }

  Widget _dropdownField({
    required String label,
    required String value,
    required Map<String, String> items,
    required ValueChanged<String> onChanged,
  }) {
    final effectiveVal = items.containsKey(value) ? value : items.keys.first;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            color: AppColors.textSecondary,
            fontSize: 11,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 4),
        Container(
          height: 36,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          decoration: BoxDecoration(
            color: AppColors.background,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: AppColors.border),
          ),
          child: DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              isExpanded: true,
              value: effectiveVal,
              style: const TextStyle(
                color: AppColors.textPrimary,
                fontSize: 12,
                fontWeight: FontWeight.w700,
              ),
              items: items.entries
                  .map((e) => DropdownMenuItem(value: e.key, child: Text(e.value)))
                  .toList(),
              onChanged: (v) {
                if (v != null && v != value) onChanged(v);
              },
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildSectionCard(TodoGeneratedSectionModel sec, bool isDe) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  color: AppColors.purpleIcon,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  isDe ? sec.titleDe : sec.titleEn,
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 14.5,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
              if (sec.overdueCount > 0) ...[
                _summaryChip(
                  '${sec.overdueCount} ${isDe ? "überf." : "overdue"}',
                  const Color(0xFFFEE2E2),
                  const Color(0xFFB91C1C),
                ),
                const SizedBox(width: 6),
              ],
              _summaryChip(
                '${sec.openCount} ${isDe ? "offen" : "open"}',
                sec.openCount > 0 ? const Color(0xFFFEF3C7) : const Color(0xFFDCFCE7),
                sec.openCount > 0 ? const Color(0xFFB45309) : const Color(0xFF15803D),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ...sec.rows.map((row) => _buildPeriodRow(row, isDe)),
        ],
      ),
    );
  }

  Widget _buildPeriodRow(TodoGeneratedPeriodRowModel row, bool isDe) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(11),
      decoration: BoxDecoration(
        color: row.hasOverdue ? const Color(0xFFFEF2F2) : AppColors.background,
        borderRadius: BorderRadius.circular(13),
        border: Border.all(
          color: row.hasOverdue ? const Color(0xFFFCA5A5) : AppColors.border,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                isDe ? row.periodLabelDe : row.periodLabelEn,
                style: TextStyle(
                  color: row.hasOverdue ? const Color(0xFFB91C1C) : AppColors.textPrimary,
                  fontSize: 13.5,
                  fontWeight: FontWeight.w900,
                ),
              ),
              if (row.hasOverdue) ...[
                const SizedBox(width: 6),
                const Icon(Icons.warning_amber_rounded, size: 15, color: Color(0xFFDC2626)),
              ],
            ],
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: row.cells.map((cell) => _buildCellPill(cell, isDe)).toList(),
          ),
        ],
      ),
    );
  }

  Widget _buildCellPill(TodoGeneratedCellModel cell, bool isDe) {
    final bg = cell.status == 'done'
        ? const Color(0xFFECFDF5)
        : cell.status == 'in_progress'
            ? const Color(0xFFFFFBEB)
            : const Color(0xFFFEF2F2);
    final fg = cell.status == 'done'
        ? const Color(0xFF047857)
        : cell.status == 'in_progress'
            ? const Color(0xFFB45309)
            : const Color(0xFFB91C1C);
    final border = cell.status == 'done'
        ? const Color(0xFFA7F3D0)
        : cell.status == 'in_progress'
            ? const Color(0xFFFDE68A)
            : const Color(0xFFFECACA);

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            isDe ? cell.labelDe : cell.labelEn,
            style: TextStyle(
              color: fg,
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(width: 6),
          DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              value: cell.status,
              isDense: true,
              iconSize: 16,
              style: TextStyle(
                color: fg,
                fontSize: 11,
                fontWeight: FontWeight.w900,
              ),
              items: [
                DropdownMenuItem(value: 'open', child: Text(isDe ? 'Offen' : 'Open')),
                DropdownMenuItem(value: 'in_progress', child: Text(isDe ? 'In Arbeit' : 'In progress')),
                DropdownMenuItem(value: 'done', child: Text(isDe ? 'Erledigt' : 'Done')),
              ],
              onChanged: (val) {
                if (val != null && val != cell.status) {
                  _updateCell(cell.cellKey, val);
                }
              },
            ),
          ),
        ],
      ),
    );
  }
}
