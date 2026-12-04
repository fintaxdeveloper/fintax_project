import 'package:flutter/material.dart';

import '../../../../../core/theme/app_colors.dart';
import '../../../models/admin_dashboard_model.dart';
import '../../../models/client_dossier_model.dart';

class AdminClientsCard extends StatefulWidget {
  final List<AdminClientItem> clients;
  final List<ClientDossierModel>? dossiers;
  final List<ClientDossierModel> archivedDossiers;
  final bool isDe;
  final Function(AdminClientItem)? onClientTap;
  final void Function(ClientDossierModel dossier, {String? highlightKey})? onDossierTap;
  final void Function(ClientDossierModel dossier)? onReactivateTap;
  final String searchQuery;
  final ValueChanged<String>? onSearchChanged;
  final String activeFilter; // 'all' | 'complete' | 'in_progress' | 'open'
  final ValueChanged<String>? onFilterChanged;
  final VoidCallback? onAddNewClient;
  final VoidCallback? onViewAll;

  const AdminClientsCard({
    super.key,
    this.clients = const [],
    this.dossiers,
    this.archivedDossiers = const [],
    required this.isDe,
    this.onClientTap,
    this.onDossierTap,
    this.onReactivateTap,
    this.searchQuery = '',
    this.onSearchChanged,
    this.activeFilter = 'all',
    this.onFilterChanged,
    this.onAddNewClient,
    this.onViewAll,
  });

  @override
  State<AdminClientsCard> createState() => _AdminClientsCardState();
}

class _AdminClientsCardState extends State<AdminClientsCard> {
  bool _archiveExpanded = false;

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;
    final effectiveDossiers = widget.dossiers ??
        ClientOverviewSummary.fallbackSeed().clients;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Top Header + "+ New client" button
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  isDe ? 'Mandantenübersicht' : 'Client overview',
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 16,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
              if (widget.onAddNewClient != null)
                InkWell(
                  onTap: widget.onAddNewClient,
                  borderRadius: BorderRadius.circular(10),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                    decoration: BoxDecoration(
                      color: const Color(0xFF10B981),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.add_rounded, size: 15, color: Colors.white),
                        const SizedBox(width: 4),
                        Text(
                          isDe ? 'Neuer Mandant' : 'New client',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),

          const SizedBox(height: 12),

          // Search Input
          if (widget.onSearchChanged != null) ...[
            SizedBox(
              height: 40,
              child: TextField(
                onChanged: widget.onSearchChanged,
                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                decoration: InputDecoration(
                  hintText: isDe
                      ? 'Suche: Name, KdNr., Steuernr., Finanzamt...'
                      : 'Search: name, client no., tax no., tax office...',
                  hintStyle: const TextStyle(color: AppColors.textTertiary, fontSize: 12),
                  prefixIcon: const Icon(Icons.search_rounded, size: 18, color: AppColors.textSecondary),
                  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  filled: true,
                  fillColor: AppColors.background,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],

          // Filter Pills: All / Complete / In progress / Open
          if (widget.onFilterChanged != null) ...[
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              physics: const BouncingScrollPhysics(),
              child: Row(
                children: [
                  _filterPill('all', isDe ? 'Alle' : 'All'),
                  _filterPill('complete', isDe ? 'Vollständig' : 'Complete'),
                  _filterPill('in_progress', isDe ? 'In Arbeit' : 'In progress'),
                  _filterPill('open', isDe ? 'Offen' : 'Open'),
                ],
              ),
            ),
            const SizedBox(height: 12),
          ],

          if (effectiveDossiers.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 18),
              child: Center(
                child: Text(
                  isDe ? 'Keine Mandanten gefunden' : 'No clients found',
                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5),
                ),
              ),
            )
          else
            ...effectiveDossiers.map((dossier) => _buildDossierRow(dossier, isDe)),

          // Collapsible Archive section at bottom
          if (widget.archivedDossiers.isNotEmpty) ...[
            const SizedBox(height: 6),
            const Divider(color: AppColors.borderLight),
            InkWell(
              onTap: () => setState(() => _archiveExpanded = !_archiveExpanded),
              borderRadius: BorderRadius.circular(10),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
                child: Row(
                  children: [
                    Icon(
                      _archiveExpanded
                          ? Icons.keyboard_arrow_down_rounded
                          : Icons.keyboard_arrow_right_rounded,
                      size: 18,
                      color: AppColors.textSecondary,
                    ),
                    const SizedBox(width: 6),
                    Text(
                      isDe
                          ? 'Archiv (${widget.archivedDossiers.length})'
                          : 'Archive (${widget.archivedDossiers.length})',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (_archiveExpanded)
              ...widget.archivedDossiers.map(
                (arch) => Container(
                  margin: const EdgeInsets.only(top: 8),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: InkWell(
                          onTap: () {
                            if (widget.onDossierTap != null) {
                              widget.onDossierTap!(arch);
                            } else {
                              widget.onClientTap?.call(arch.toAdminClientItem());
                            }
                          },
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${arch.clientNumber} · ${arch.name}',
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              Text(
                                '${arch.legalForm} • ${arch.progress}%',
                                style: const TextStyle(
                                  color: AppColors.textTertiary,
                                  fontSize: 11,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      if (widget.onReactivateTap != null)
                        TextButton(
                          onPressed: () => widget.onReactivateTap!(arch),
                          style: TextButton.styleFrom(
                            backgroundColor: AppColors.emeraldBox,
                            foregroundColor: AppColors.emeraldIcon,
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(8),
                            ),
                          ),
                          child: Text(
                            isDe ? 'Reaktivieren' : 'Reactivate',
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _filterPill(String key, String label) {
    final selected = widget.activeFilter == key;
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: InkWell(
        onTap: () => widget.onFilterChanged?.call(key),
        borderRadius: BorderRadius.circular(20),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: selected ? AppColors.primary : AppColors.background,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
              color: selected ? AppColors.primary : AppColors.border,
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              color: selected ? Colors.white : AppColors.textSecondary,
              fontSize: 11.5,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildDossierRow(ClientDossierModel d, bool isDe) {
    final isDunning = d.dunningFlagged;
    final cardBg = isDunning ? const Color(0xFFFEF2F2) : AppColors.background;
    final cardBorder = isDunning ? const Color(0xFFFCA5A5) : AppColors.border;
    final nameColor = isDunning ? const Color(0xFFB91C1C) : AppColors.textPrimary;

    final progressBarColor = d.progress == 100
        ? const Color(0xFF10B981)
        : d.progress == 0
            ? const Color(0xFFDC2626)
            : const Color(0xFFD97706);

    final addrParts = [
      if (d.street.isNotEmpty) d.street,
      if (d.zipCity.isNotEmpty) d.zipCity,
    ].join(', ');
    final subLine = [
      if (addrParts.isNotEmpty) addrParts,
      if (d.taxOffice.isNotEmpty) '${isDe ? "FA" : "Tax office"}: ${d.taxOffice}',
    ].join(' • ');

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: cardBorder, width: isDunning ? 1.4 : 1.0),
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: () {
            if (widget.onDossierTap != null) {
              widget.onDossierTap!(d);
            } else {
              widget.onClientTap?.call(d.toAdminClientItem());
            }
          },
          borderRadius: BorderRadius.circular(16),
          child: Padding(
            padding: const EdgeInsets.all(13),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Top Row: Client No + Name + Red Dunning Flag + To-dos Badge
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: isDunning
                            ? const Color(0xFFFEE2E2)
                            : AppColors.primaryLight,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        d.clientNumber,
                        style: TextStyle(
                          color: isDunning ? const Color(0xFFB91C1C) : AppColors.primary,
                          fontSize: 11.5,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            d.name,
                            style: TextStyle(
                              color: nameColor,
                              fontSize: 14.5,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          if (isDunning)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(
                                color: const Color(0xFFDC2626),
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                '⚠ ${d.overdueInvoicesCount}',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w900,
                                ),
                              ),
                            ),
                          Text(
                            '${isDe ? "Mandant" : "Client"} · ${d.legalForm}',
                            style: const TextStyle(
                              color: AppColors.textTertiary,
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 6),
                    _buildTodoBadge(d, isDe),
                  ],
                ),

                if (subLine.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      const Icon(Icons.location_on_outlined, size: 13, color: AppColors.textSecondary),
                      const SizedBox(width: 4),
                      Expanded(
                        child: Text(
                          subLine,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 11.5,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],

                const SizedBox(height: 10),

                // 10-Column Checklist Matrix (7 Documents + 3 Internal) — Tapping jumps to highlighted field
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  physics: const BouncingScrollPhysics(),
                  child: Row(
                    children: [
                      _checkItem(d, 'ID', d.documents['id_copy']?.present == true, 'id_copy'),
                      _checkItem(d, 'TaxID', d.documents['tax_id']?.present == true, 'tax_id'),
                      _checkItem(d, 'IBAN', d.documents['iban']?.present == true, 'iban'),
                      _checkItem(d, 'TaxNo', d.documents['tax_number']?.present == true, 'tax_number'),
                      _checkItem(d, 'BG', d.documents['bg']?.present == true, 'bg'),
                      _checkItem(d, 'PIN', d.documents['bg_pin']?.present == true, 'bg_pin'),
                      _checkItem(d, 'CoNo', d.documents['company_number']?.present == true, 'company_number'),
                      Container(
                        width: 1,
                        height: 18,
                        margin: const EdgeInsets.only(right: 8),
                        color: AppColors.borderStrong,
                      ),
                      _checkItem(d, 'Agenda', d.internalTasks['agenda']?.done == true, 'agenda'),
                      _checkItem(d, 'Elster', d.internalTasks['elster']?.done == true, 'elster'),
                      _checkItem(d, isDe ? 'FA' : 'TO', d.internalTasks['tax_registration']?.done == true, 'tax_registration'),
                    ],
                  ),
                ),

                const SizedBox(height: 11),

                // Progress Bar & App items Pill
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        Text(
                          isDe ? 'Fortschritt:' : 'Progress:',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(width: 6),
                        SizedBox(
                          width: 78,
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(4),
                            child: LinearProgressIndicator(
                              value: (d.progress.clamp(0, 100)) / 100.0,
                              backgroundColor: AppColors.border,
                              color: progressBarColor,
                              minHeight: 6,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Text(
                          '${d.progress}%',
                          style: TextStyle(
                            color: progressBarColor,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ],
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0284C7).withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        isDe
                            ? '${d.totalOpenAppItems} aus App'
                            : '${d.totalOpenAppItems} App items',
                        style: const TextStyle(
                          color: Color(0xFF0284C7),
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildTodoBadge(ClientDossierModel d, bool isDe) {
    if (d.todosOverdueCount > 0) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
          color: const Color(0xFF991B1B).withValues(alpha: 0.12),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          isDe
              ? '${d.todosOverdueCount} überfällig'
              : '${d.todosOverdueCount} overdue',
          style: const TextStyle(
            color: Color(0xFF991B1B),
            fontSize: 10.5,
            fontWeight: FontWeight.w800,
          ),
        ),
      );
    }
    if (d.todosOpenCount > 0) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
          color: const Color(0xFFD97706).withValues(alpha: 0.14),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          isDe ? '${d.todosOpenCount} offen' : '${d.todosOpenCount} open',
          style: const TextStyle(
            color: Color(0xFFB45309),
            fontSize: 10.5,
            fontWeight: FontWeight.w800,
          ),
        ),
      );
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: const Color(0xFF10B981).withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(8),
      ),
      child: const Icon(Icons.check_rounded, size: 13, color: Color(0xFF059669)),
    );
  }

  Widget _checkItem(
    ClientDossierModel d,
    String title,
    bool passed,
    String fieldKey,
  ) {
    return GestureDetector(
      onTap: () {
        if (widget.onDossierTap != null) {
          widget.onDossierTap!(d, highlightKey: fieldKey);
        } else {
          widget.onClientTap?.call(d.toAdminClientItem());
        }
      },
      child: Container(
        margin: const EdgeInsets.only(right: 6),
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
        decoration: BoxDecoration(
          color: passed
              ? const Color(0xFF10B981).withValues(alpha: 0.11)
              : const Color(0xFFEF4444).withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: passed
                ? const Color(0xFF10B981).withValues(alpha: 0.25)
                : const Color(0xFFEF4444).withValues(alpha: 0.25),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              title,
              style: const TextStyle(
                color: AppColors.textPrimary,
                fontSize: 10,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(width: 3),
            Icon(
              passed ? Icons.check_rounded : Icons.close_rounded,
              size: 12,
              color: passed ? const Color(0xFF10B981) : const Color(0xFFEF4444),
            ),
          ],
        ),
      ),
    );
  }
}
