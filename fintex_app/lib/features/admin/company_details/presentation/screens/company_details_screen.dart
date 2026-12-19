import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_loading_widget.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../models/admin_dashboard_model.dart';
import '../../models/admin_company_detail_model.dart';
import '../widgets/company_details_detail_panel.dart';
import '../widgets/company_details_filter_bar.dart';
import '../widgets/company_details_list_item.dart';

class CompanyDetailsScreen extends StatefulWidget {
  final AdminClientItem? client;
  final bool isDe;

  const CompanyDetailsScreen({
    super.key,
    this.client,
    required this.isDe,
  });

  @override
  State<CompanyDetailsScreen> createState() => _CompanyDetailsScreenState();
}

class _CompanyDetailsScreenState extends State<CompanyDetailsScreen> {
  final TextEditingController _searchController = TextEditingController();
  String _selectedStatus = 'open';
  bool _isLoading = true;
  bool _isUpdating = false;
  List<AdminCompanyDetailItem> _items = [];
  AdminCompanyDetailItem? _selectedItem;

  @override
  void initState() {
    super.initState();
    _fetchItems();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _fetchItems() async {
    setState(() => _isLoading = true);
    final res = await ApiService.getAdminCompanyDetails(
      status: _selectedStatus,
      search: _searchController.text.trim(),
      clientId: widget.client?.id ?? '',
    );

    if (!mounted) return;
    final list = res ?? _fallbackDemoItems();
    setState(() {
      _items = list;
      if (list.isNotEmpty) {
        final existingId = _selectedItem?.clientId;
        _selectedItem = list.firstWhere(
          (e) => e.clientId == existingId,
          orElse: () => list.first,
        );
      } else {
        _selectedItem = null;
      }
      _isLoading = false;
    });
  }

  List<AdminCompanyDetailItem> _fallbackDemoItems() {
    final all = [
      const AdminCompanyDetailItem(
        clientId: 'demo_client_753',
        clientName: 'Café Mainblick',
        clientNumber: 'KdNr 753',
        title: 'Company details: Company details – switching adviser',
        shortTitle: 'Company details – switching adviser',
        receivedAt: '2026-11-29T12:48:00Z',
        deadlineAt: '2026-12-04T14:48:00Z',
        diffHours: 72,
        urgency: 'amber',
        status: 'new',
        assignee: 'M. Niazi',
        agendaChecked: false,
        queryMessage: '',
        clientAppStatusText: 'Company details sent.',
        submittedData: [
          AdminSubmittedField(label: 'Legal form', value: 'Sole proprietorship'),
          AdminSubmittedField(label: 'Previous adviser', value: 'Steuerbüro Beispiel & Partner'),
          AdminSubmittedField(label: 'Tax number', value: '035 812 44021'),
        ],
        documents: [
          AdminAttachedDoc(key: 'id_copy', filename: 'ausweis.jpg'),
          AdminAttachedDoc(key: 'trade_registration', filename: 'gewerbeanmeldung.pdf'),
          AdminAttachedDoc(key: 'bank_account', filename: 'bankkarte.jpg'),
          AdminAttachedDoc(key: 'power_of_attorney', filename: 'vollmacht_signiert.pdf'),
        ],
        checklist: [
          AdminChecklistItem(key: 'id_copy', label: 'ID', status: 'received'),
          AdminChecklistItem(key: 'trade_registration', label: 'Trade registration', status: 'received'),
          AdminChecklistItem(key: 'bank_account', label: 'Bank account', status: 'received'),
          AdminChecklistItem(key: 'shareholder_tax_ids', label: 'Owner tax ID', status: 'received'),
          AdminChecklistItem(key: 'tax_number', label: 'Tax number', status: 'received'),
        ],
        history: [
          AdminHistoryEntry(timestamp: '2026-11-29T12:48:00Z', action: 'Received via app', actor: 'Client App'),
        ],
      ),
      const AdminCompanyDetailItem(
        clientId: 'demo_client_755',
        clientName: 'Logistik Kaya UG',
        clientNumber: 'KdNr 755',
        title: 'Company details: Company details – new UG',
        shortTitle: 'Company details – new UG',
        receivedAt: '2026-12-01T04:48:00Z',
        deadlineAt: '2026-12-05T14:48:00Z',
        diffHours: 96,
        urgency: 'grey',
        status: 'new',
        assignee: 'Team Dubai',
        agendaChecked: false,
        queryMessage: '',
        clientAppStatusText: 'Company details sent.',
        submittedData: [
          AdminSubmittedField(label: 'Legal form', value: 'UG'),
          AdminSubmittedField(label: 'Situation', value: 'New business'),
        ],
        documents: [
          AdminAttachedDoc(key: 'shareholder_tax_ids', filename: 'ausweis_gf.jpg'),
          AdminAttachedDoc(key: 'articles_of_association', filename: 'notarunterlagen.pdf'),
          AdminAttachedDoc(key: 'bank_account', filename: 'bankkarte.jpg'),
          AdminAttachedDoc(key: 'power_of_attorney', filename: 'vollmacht_signiert.pdf'),
        ],
        checklist: [
          AdminChecklistItem(key: 'shareholder_tax_ids', label: 'Shareholder IDs', status: 'received'),
          AdminChecklistItem(key: 'articles_of_association', label: 'Notary documents', status: 'received'),
          AdminChecklistItem(key: 'bank_account', label: 'Bank account', status: 'received'),
        ],
        history: [
          AdminHistoryEntry(timestamp: '2026-12-01T04:48:00Z', action: 'Received via app', actor: 'Client App'),
        ],
      ),
    ];

    final q = _searchController.text.trim().toLowerCase();
    return all.where((item) {
      if (_selectedStatus == 'open' && item.status == 'done') return false;
      if (_selectedStatus != 'open' && _selectedStatus != 'all' && item.status != _selectedStatus) return false;
      if (q.isNotEmpty) {
        return item.clientName.toLowerCase().contains(q) ||
            item.clientNumber.toLowerCase().contains(q);
      }
      return true;
    }).toList();
  }

  Future<void> _performAction({
    required String action,
    String? assignee,
    String? queryMessage,
    bool? agendaChecked,
  }) async {
    final target = _selectedItem;
    if (target == null) return;

    setState(() => _isUpdating = true);
    final res = await ApiService.updateAdminCompanyDetail(
      clientId: target.clientId,
      action: action,
      assignee: assignee,
      queryMessage: queryMessage,
      agendaChecked: agendaChecked,
    );

    if (!mounted) return;
    setState(() => _isUpdating = false);

    if (res['ok'] == true) {
      if (action == 'done') {
        AppSnackbar.success(
          context,
          widget.isDe
              ? 'Abgeschlossen & Mandantenübersicht aktualisiert'
              : 'Marked as Done & synced to client overview',
        );
      } else if (action == 'ask_client') {
        AppSnackbar.info(
          context,
          widget.isDe ? 'Rückfrage an Mandant gesendet' : 'Query sent to client',
        );
      }
      await _fetchItems();
    } else {
      AppSnackbar.error(context, res['error']?.toString() ?? AppSnackbar.tr('Update failed', 'Aktualisierung fehlgeschlagen'));
    }
  }

  Future<void> _showAskClientDialog() async {
    final ctrl = TextEditingController();
    final isDe = widget.isDe;
    final msg = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Text(
          isDe ? 'Rückfrage an Mandant' : 'Ask Client',
          style: const TextStyle(fontWeight: FontWeight.w900),
        ),
        content: TextField(
          controller: ctrl,
          maxLines: 3,
          decoration: InputDecoration(
            hintText: isDe
                ? 'Welche Information oder welches Dokument fehlt?'
                : 'What information or document is needed?',
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(isDe ? 'Abbrechen' : 'Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, ctrl.text.trim()),
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF7C3AED),
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
            child: Text(isDe ? 'Senden' : 'Send Query'),
          ),
        ],
      ),
    );
    ctrl.dispose();

    if (msg != null && msg.isNotEmpty) {
      await _performAction(action: 'ask_client', queryMessage: msg);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;
    final titleText = widget.client != null
        ? '${isDe ? 'Unternehmensdetails' : 'Company details'} — ${widget.client!.name}'
        : (isDe ? 'Unternehmensdetails' : 'Company details');

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        scrolledUnderElevation: 0,
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
        title: Text(
          titleText,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(
            color: AppColors.textPrimary,
            fontSize: 17,
            fontWeight: FontWeight.w900,
          ),
        ),
        actions: [
          IconButton(
            onPressed: _fetchItems,
            icon: const Icon(Icons.refresh_rounded, color: AppColors.textPrimary),
          ),
        ],
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1, color: AppColors.border),
        ),
      ),
      body: Column(
        children: [
          // 1. Search & Status Filter Bar
          if (widget.client == null)
            CompanyDetailsFilterBar(
              searchController: _searchController,
              selectedStatus: _selectedStatus,
              isDe: isDe,
              onSearchChanged: (_) => _fetchItems(),
              onStatusChanged: (s) {
                setState(() => _selectedStatus = s);
                _fetchItems();
              },
            ),

          // 2. Content Area
          Expanded(
            child: _isLoading
                ? AppLoadingWidget.center()
                : _items.isEmpty
                    ? Center(
                        child: Text(
                          isDe ? 'Keine offenen Einträge.' : 'No open items.',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      )
                    : RefreshIndicator(
                        onRefresh: _fetchItems,
                        color: AppColors.primary,
                        child: ListView(
                          physics: const AlwaysScrollableScrollPhysics(
                            parent: BouncingScrollPhysics(),
                          ),
                          padding: const EdgeInsets.all(14),
                          children: [
                            // Queue List (if multiple or in global queue mode)
                            if (widget.client == null) ...[
                              ..._items.map(
                                (item) => CompanyDetailsListItem(
                                  item: item,
                                  isSelected: _selectedItem?.clientId == item.clientId,
                                  isDe: isDe,
                                  onTap: () => setState(() => _selectedItem = item),
                                ),
                              ),
                              const SizedBox(height: 10),
                            ],

                            // Selected Item Detail Panel
                            if (_selectedItem != null)
                              CompanyDetailsDetailPanel(
                                item: _selectedItem!,
                                isDe: isDe,
                                isUpdating: _isUpdating,
                                onAssign: (assignee) => _performAction(
                                  action: 'assign',
                                  assignee: assignee,
                                ),
                                onToggleAgenda: (val) => _performAction(
                                  action: 'toggle_agenda',
                                  agendaChecked: val,
                                ),
                                onStartWorking: () => _performAction(action: 'start_working'),
                                onDone: () => _performAction(
                                  action: 'done',
                                  agendaChecked: _selectedItem!.agendaChecked,
                                ),
                                onAskClient: _showAskClientDialog,
                              ),
                          ],
                        ),
                      ),
          ),
        ],
      ),
    );
  }
}
