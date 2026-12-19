import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_loading_widget.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../models/admin_dashboard_model.dart';

class BookkeepingScreen extends StatefulWidget {
  final AdminClientItem client;
  final bool isDe;

  const BookkeepingScreen({
    super.key,
    required this.client,
    required this.isDe,
  });

  @override
  State<BookkeepingScreen> createState() => _BookkeepingScreenState();
}

class _BookkeepingScreenState extends State<BookkeepingScreen> {
  bool _loading = true;
  bool _busy = false;
  Map<String, dynamic>? _record;
  int _bankOpen = 0;
  int _cashOpen = 0;

  // Navigation: null = overview tiles, 'bank' = bank view, 'cash' = cash view
  String? _area;
  String? _selectedAccountId;
  int _bankTabIndex = 0; // 0 = Statements, 1 = Receipts
  int _cashTabIndex = 0; // 0 = Cash book, 1 = Receipts
  final Set<String> _expandedMonths = <String>{};

  bool get _de => widget.isDe;
  String _t(String en, String de) => _de ? de : en;

  String get _clientKey {
    final numStr = widget.client.clientNumber.trim();
    if (numStr.isNotEmpty) return numStr;
    return widget.client.id;
  }

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() => _loading = true);
    final res = await ApiService.getAdminBookkeepingDetail(_clientKey);
    if (!mounted) return;
    if (res != null && res['record'] is Map<String, dynamic>) {
      final rec = Map<String, dynamic>.from(res['record'] as Map);
      setState(() {
        _record = rec;
        _bankOpen = (res['bank_open'] as num?)?.toInt() ?? 0;
        _cashOpen = (res['cash_open'] as num?)?.toInt() ?? 0;
        _loading = false;
      });
      _ensureDefaultExpanded(rec);
    } else {
      setState(() {
        _record = null;
        _loading = false;
      });
    }
  }

  void _ensureDefaultExpanded(Map<String, dynamic> rec) {
    if (_expandedMonths.isNotEmpty) return;
    final accounts = _listOfMaps(rec['bank_accounts']);
    if (accounts.isNotEmpty) {
      final months = _listOfMaps(accounts.first['months']);
      if (months.isNotEmpty) {
        _expandedMonths.add('bank:${accounts.first['id']}:${months.first['month_key']}');
      }
    }
    final cashMonths = _listOfMaps(rec['cash_months']);
    if (cashMonths.isNotEmpty) {
      _expandedMonths.add('cash:${cashMonths.first['month_key']}');
    }
  }

  List<Map<String, dynamic>> _listOfMaps(dynamic raw) {
    if (raw is! List) return const [];
    return raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  Future<void> _performRowAction({
    required String area,
    String? accountId,
    required String monthKey,
    String? entryId,
    String? receiptId,
    required String action,
    String? queryText,
  }) async {
    if (_busy) return;
    setState(() => _busy = true);
    final res = await ApiService.postAdminBookkeepingRowAction(_clientKey, {
      'area': area,
      if (accountId != null) 'account_id': accountId,
      'month_key': monthKey,
      if (entryId != null) 'entry_id': entryId,
      if (receiptId != null) 'receipt_id': receiptId,
      'action': action,
      if (queryText != null && queryText.trim().isNotEmpty) 'query_text': queryText.trim(),
    });
    if (!mounted) return;
    setState(() => _busy = false);
    if (res['ok'] == true && res['record'] is Map) {
      await _loadData();
      if (!mounted) return;
      AppSnackbar.success(
        context,
        _t('Updated successfully', 'Erfolgreich aktualisiert'),
      );
    } else {
      AppSnackbar.error(
        context,
        res['error']?.toString() ?? _t('Action failed', 'Aktion fehlgeschlagen'),
      );
    }
  }

  Future<void> _generateCsv({
    required String area,
    String? accountId,
    required String monthKey,
  }) async {
    if (_busy) return;
    setState(() => _busy = true);
    final res = await ApiService.generateAdminBookkeepingCsv(_clientKey, {
      'area': area,
      if (accountId != null) 'account_id': accountId,
      'month_key': monthKey,
    });
    if (!mounted) return;
    setState(() => _busy = false);
    if (res['ok'] == true) {
      await _loadData();
      if (!mounted) return;
      AppSnackbar.success(
        context,
        '${_t('Agenda CSV created', 'Agenda-CSV erstellt')}: ${res['csv_path'] ?? ''}',
      );
    } else {
      AppSnackbar.error(
        context,
        res['error']?.toString() ?? _t('CSV generation failed', 'CSV-Erstellung fehlgeschlagen'),
      );
    }
  }

  int _countOpenItems(List<Map<String, dynamic>> items) {
    int count = 0;
    for (final item in items) {
      final st = (item['status'] ?? '').toString();
      if (st == 'missing' || st == 'problem' || st == 'requested') count++;
    }
    return count;
  }

  String _formatEuro(dynamic val) {
    final num n = val is num ? val : (double.tryParse(val?.toString() ?? '0') ?? 0);
    return '${n.toStringAsFixed(2).replaceAll('.', ',')} €';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, color: AppColors.textPrimary, size: 18),
          onPressed: () {
            if (_selectedAccountId != null) {
              setState(() => _selectedAccountId = null);
            } else if (_area != null) {
              setState(() => _area = null);
            } else {
              Navigator.of(context).pop();
            }
          },
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _t('Bookkeeping', 'Finanzbuchhaltung'),
              style: const TextStyle(
                color: AppColors.textPrimary,
                fontSize: 17,
                fontWeight: FontWeight.w700,
              ),
            ),
            Text(
              '${widget.client.clientNumber} · ${widget.client.name}',
              style: const TextStyle(
                color: AppColors.textSecondary,
                fontSize: 12,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: _loading ? null : _loadData,
            icon: const Icon(Icons.refresh_rounded, color: AppColors.textPrimary),
          ),
        ],
      ),
      body: _loading
          ? AppLoadingWidget.center()
          : _record == null
              ? _buildEmptyState()
              : _buildBody(),
    );
  }

  Widget _buildEmptyState() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.account_balance_wallet_outlined, size: 48, color: AppColors.textTertiary),
            const SizedBox(height: 12),
            Text(
              _t('No bookkeeping data found for this client.', 'Keine Buchhaltungsdaten für diesen Mandanten gefunden.'),
              textAlign: TextAlign.center,
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 14),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildBody() {
    if (_area == null) return _buildAreaTiles();
    if (_area == 'bank') return _buildBankView();
    return _buildCashView();
  }

  Widget _buildAreaTiles() {
    final rec = _record!;
    final accounts = _listOfMaps(rec['bank_accounts']);
    final cashBalance = rec['cash_balance'] ?? 0;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _buildTileCard(
          icon: Icons.account_balance_rounded,
          iconBg: AppColors.blueBox,
          iconColor: AppColors.blueIcon,
          title: _t('Bank', 'Bank'),
          subtitle: '${accounts.length} ${_t('accounts', 'Konten')}',
          openCount: _bankOpen,
          onTap: () => setState(() {
            _area = 'bank';
            _selectedAccountId = null;
          }),
        ),
        const SizedBox(height: 12),
        _buildTileCard(
          icon: Icons.payments_rounded,
          iconBg: AppColors.emeraldBox,
          iconColor: AppColors.emeraldIcon,
          title: _t('Cash', 'Kasse'),
          subtitle: '${_t('Balance', 'Kassenbestand')}: ${_formatEuro(cashBalance)}',
          openCount: _cashOpen,
          onTap: () => setState(() => _area = 'cash'),
        ),
      ],
    );
  }

  Widget _buildTileCard({
    required IconData icon,
    required Color iconBg,
    required Color iconColor,
    required String title,
    required String subtitle,
    required int openCount,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.border),
        ),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: iconBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: iconColor, size: 22),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    subtitle,
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
                  ),
                ],
              ),
            ),
            _buildStatusBadge(openCount),
            const SizedBox(width: 8),
            const Icon(Icons.chevron_right_rounded, color: AppColors.textTertiary),
          ],
        ),
      ),
    );
  }

  Widget _buildStatusBadge(int openCount) {
    final bool isDone = openCount == 0;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: isDone ? const Color(0xFFDCFCE7) : const Color(0xFFFEE2E2),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        isDone ? '✓ ${_t('Done', 'Fertig')}' : '$openCount ${_t('open', 'offen')}',
        style: TextStyle(
          color: isDone ? const Color(0xFF15803D) : const Color(0xFFB91C1C),
          fontSize: 12,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }

  Widget _buildBankView() {
    final accounts = _listOfMaps(_record!['bank_accounts']);
    if (_selectedAccountId == null) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _buildBreadcrumb([
            _BreadcrumbPart(_t('Overview', 'Übersicht'), () => setState(() => _area = null)),
            _BreadcrumbPart(_t('Bank', 'Bank'), null),
          ]),
          const SizedBox(height: 12),
          ...accounts.map((acc) {
            final months = _listOfMaps(acc['months']);
            int accOpen = 0;
            for (final m in months) {
              accOpen += _countOpenItems(_listOfMaps(m['entries']));
              accOpen += _countOpenItems(_listOfMaps(m['receipts']));
            }
            return Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: InkWell(
                onTap: () => setState(() {
                  _selectedAccountId = acc['id']?.toString();
                  if (months.isNotEmpty) {
                    _expandedMonths.add('bank:${acc['id']}:${months.first['month_key']}');
                  }
                }),
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.account_balance_rounded, color: AppColors.blueIcon),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${acc['bank_name']} · •••• ${acc['last4']}',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontWeight: FontWeight.w700,
                                fontSize: 15,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              'SKR03 ${acc['skr03_account']}',
                              style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                            ),
                          ],
                        ),
                      ),
                      _buildStatusBadge(accOpen),
                      const SizedBox(width: 6),
                      const Icon(Icons.chevron_right_rounded, color: AppColors.textTertiary),
                    ],
                  ),
                ),
              ),
            );
          }),
        ],
      );
    }

    final acc = accounts.firstWhere(
      (a) => a['id']?.toString() == _selectedAccountId,
      orElse: () => accounts.first,
    );
    final months = _listOfMaps(acc['months']);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _buildBreadcrumb([
          _BreadcrumbPart(_t('Overview', 'Übersicht'), () => setState(() {
                _area = null;
                _selectedAccountId = null;
              })),
          _BreadcrumbPart(_t('Bank', 'Bank'), () => setState(() => _selectedAccountId = null)),
          _BreadcrumbPart(acc['bank_name']?.toString() ?? 'Account', null),
        ]),
        const SizedBox(height: 12),
        _buildTabBar(
          tabs: [_t('Statements', 'Kontoauszüge'), _t('Receipts', 'Belege')],
          selectedIndex: _bankTabIndex,
          onSelect: (idx) => setState(() => _bankTabIndex = idx),
        ),
        const SizedBox(height: 12),
        ...months.map((m) => _buildMonthCard(
              area: 'bank',
              accountId: acc['id']?.toString(),
              month: m,
              isReceiptsTab: _bankTabIndex == 1,
            )),
      ],
    );
  }

  Widget _buildCashView() {
    final months = _listOfMaps(_record!['cash_months']);
    final cashBalance = _record!['cash_balance'] ?? 0;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _buildBreadcrumb([
          _BreadcrumbPart(_t('Overview', 'Übersicht'), () => setState(() => _area = null)),
          _BreadcrumbPart(_t('Cash', 'Kasse'), null),
        ]),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                _t('Current cash balance', 'Aktueller Kassenbestand'),
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600),
              ),
              Text(
                _formatEuro(cashBalance),
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w700),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _buildTabBar(
          tabs: [_t('Cash book', 'Kassenbuch'), _t('Receipts', 'Belege')],
          selectedIndex: _cashTabIndex,
          onSelect: (idx) => setState(() => _cashTabIndex = idx),
        ),
        const SizedBox(height: 12),
        ...months.map((m) => _buildMonthCard(
              area: 'cash',
              accountId: null,
              month: m,
              isReceiptsTab: _cashTabIndex == 1,
            )),
      ],
    );
  }

  Widget _buildMonthCard({
    required String area,
    String? accountId,
    required Map<String, dynamic> month,
    required bool isReceiptsTab,
  }) {
    final monthKey = month['month_key']?.toString() ?? '';
    final expandKey = area == 'bank' ? 'bank:$accountId:$monthKey' : 'cash:$monthKey';
    final isExpanded = _expandedMonths.contains(expandKey);
    final entries = _listOfMaps(month['entries']);
    final receipts = _listOfMaps(month['receipts']);
    final items = isReceiptsTab ? receipts : entries;
    final totalOpen = _countOpenItems(entries) + _countOpenItems(receipts);
    final csvGenerated = month['csv_generated'] == true;
    final label = _de ? (month['label_de'] ?? monthKey) : (month['label_en'] ?? monthKey);
    final submission = month['submission'] is Map ? Map<String, dynamic>.from(month['submission'] as Map) : null;
    final subNote = (submission?['note'] ?? '').toString().trim();

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          InkWell(
            onTap: () => setState(() {
              if (isExpanded) {
                _expandedMonths.remove(expandKey);
              } else {
                _expandedMonths.add(expandKey);
              }
            }),
            borderRadius: BorderRadius.circular(14),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          label.toString(),
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          (month['source_label'] ?? month['statement_pdf'] ?? _t('No statement uploaded', 'Kein Auszug hochgeladen')).toString(),
                          style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                        ),
                        if (submission != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 3),
                            child: Text(
                              subNote.isNotEmpty
                                  ? '${_t('Sent to tax office', 'Gesendet')}: "$subNote"'
                                  : _t('Sent to tax office ✓', 'An Kanzlei gesendet ✓'),
                              style: const TextStyle(color: Color(0xFF15803D), fontSize: 11, fontWeight: FontWeight.w600),
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (csvGenerated)
                    Container(
                      margin: const EdgeInsets.only(right: 8),
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: const Color(0xFFDBEAFE),
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: const Text(
                        'CSV',
                        style: TextStyle(color: Color(0xFF1D4ED8), fontSize: 11, fontWeight: FontWeight.w700),
                      ),
                    ),
                  _buildStatusBadge(totalOpen),
                  const SizedBox(width: 6),
                  Icon(
                    isExpanded ? Icons.keyboard_arrow_up_rounded : Icons.keyboard_arrow_down_rounded,
                    color: AppColors.textTertiary,
                  ),
                ],
              ),
            ),
          ),
          if (isExpanded) ...[
            const Divider(height: 1, color: AppColors.borderLight),
            Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                children: [
                  Row(
                    children: [
                      if (totalOpen > 0)
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: _busy
                                ? null
                                : () => _askWithMessageDialog(
                                      title: _t('Ask client about all open items', 'Mandant zu allen offenen Punkten fragen'),
                                      onSend: (msg) => _performRowAction(
                                        area: area,
                                        accountId: accountId,
                                        monthKey: monthKey,
                                        action: 'ask_all_open',
                                        queryText: msg,
                                      ),
                                    ),
                            icon: const Icon(Icons.mark_chat_unread_outlined, size: 16),
                            label: Text(_t('Ask all open', 'Alle offenen anfragen')),
                          ),
                        ),
                      if (totalOpen > 0) const SizedBox(width: 8),
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: (_busy || totalOpen > 0)
                              ? null
                              : () => _generateCsv(
                                    area: area,
                                    accountId: accountId,
                                    monthKey: monthKey,
                                  ),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            foregroundColor: Colors.white,
                          ),
                          icon: const Icon(Icons.download_rounded, size: 16),
                          label: Text(_t('Generate CSV', 'CSV erstellen')),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  if (items.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      child: Text(
                        _t('No rows in this section.', 'Keine Einträge in diesem Bereich.'),
                        style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
                      ),
                    )
                  else
                    ...items.map((item) => _buildRowTile(
                          area: area,
                          accountId: accountId,
                          monthKey: monthKey,
                          item: item,
                          isReceipt: isReceiptsTab,
                        )),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildRowTile({
    required String area,
    String? accountId,
    required String monthKey,
    required Map<String, dynamic> item,
    required bool isReceipt,
  }) {
    final status = (item['status'] ?? 'matched').toString();
    final bool isOk = status == 'matched' || status == 'no_receipt_needed' || status == 'ok';
    final bool isRequested = status == 'requested';
    final Color accent = isOk
        ? const Color(0xFF15803D)
        : (isRequested ? const Color(0xFFB45309) : const Color(0xFFB91C1C));
    final Color bg = isOk
        ? const Color(0xFFF0FDF4)
        : (isRequested ? const Color(0xFFFFFBEB) : const Color(0xFFFEF2F2));

    final titleText = isReceipt
        ? (item['filename'] ?? item['counterparty'] ?? '').toString()
        : (item['text'] ?? item['counterparty'] ?? '').toString();
    final subParts = <String>[
      if (item['date'] != null) item['date'].toString(),
      if (item['k_number'] != null) item['k_number'].toString(),
      if (item['skr03_suggestion'] != null) 'SKR03 ${item['skr03_suggestion']}',
      if (item['receipt_filename'] != null) item['receipt_filename'].toString(),
    ];

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: accent.withValues(alpha: 0.25)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                isOk ? Icons.check_circle_rounded : (isRequested ? Icons.hourglass_top_rounded : Icons.error_rounded),
                color: accent,
                size: 18,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  titleText,
                  style: const TextStyle(color: AppColors.textPrimary, fontWeight: FontWeight.w600, fontSize: 13),
                ),
              ),
              Text(
                _formatEuro(item['amount']),
                style: TextStyle(color: accent, fontWeight: FontWeight.w700, fontSize: 13),
              ),
            ],
          ),
          if (subParts.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              subParts.join(' · '),
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 11),
            ),
          ],
          if ((item['problem_reason'] ?? '').toString().isNotEmpty && !isOk) ...[
            const SizedBox(height: 4),
            Text(
              item['problem_reason'].toString(),
              style: TextStyle(color: accent, fontSize: 12, fontWeight: FontWeight.w600),
            ),
          ],
          if (isRequested && (item['client_answer'] ?? '').toString().trim().isEmpty) ...[
            const SizedBox(height: 4),
            Text(
              () {
                final wf = item['workflow'] is Map ? Map<String, dynamic>.from(item['workflow'] as Map) : null;
                final w = (wf?['when'] ?? '').toString();
                final d = w.length >= 10 ? '${w.substring(8, 10)}/${w.substring(5, 7)}' : '';
                return d.isNotEmpty ? '${_t('requested', 'angefordert')} $d' : _t('requested', 'angefordert');
              }(),
              style: const TextStyle(color: Color(0xFFB45309), fontSize: 11.5, fontWeight: FontWeight.w700),
            ),
          ],
          if ((item['client_answer'] ?? '').toString().trim().isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              '${_t('Answer', 'Antwort')}: ${item['client_answer']}',
              style: const TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.w700),
            ),
          ],
          if (status == 'missing' || status == 'problem') ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                if (status == 'missing') ...[
                  _smallActionBtn(
                    label: _t('Request', 'Anfordern'),
                    onTap: () => _askWithMessageDialog(
                      title: _t('Request receipt', 'Beleg anfordern'),
                      onSend: (msg) => _performRowAction(
                        area: area,
                        accountId: accountId,
                        monthKey: monthKey,
                        entryId: isReceipt ? null : item['id']?.toString(),
                        receiptId: isReceipt ? item['id']?.toString() : null,
                        action: 'request',
                        queryText: msg,
                      ),
                    ),
                  ),
                  _smallActionBtn(
                    label: _t('No receipt needed', 'Kein Beleg nötig'),
                    onTap: () => _performRowAction(
                      area: area,
                      accountId: accountId,
                      monthKey: monthKey,
                      entryId: isReceipt ? null : item['id']?.toString(),
                      receiptId: isReceipt ? item['id']?.toString() : null,
                      action: 'no_receipt_needed',
                    ),
                  ),
                ],
                if (status == 'problem') ...[
                  _smallActionBtn(
                    label: _t('Ask client', 'Mandant fragen'),
                    onTap: () => _askWithMessageDialog(
                      title: _t('Ask client', 'Mandant fragen'),
                      onSend: (msg) => _performRowAction(
                        area: area,
                        accountId: accountId,
                        monthKey: monthKey,
                        entryId: isReceipt ? null : item['id']?.toString(),
                        receiptId: isReceipt ? item['id']?.toString() : null,
                        action: 'ask_client',
                        queryText: msg,
                      ),
                    ),
                  ),
                  _smallActionBtn(
                    label: _t('Accept difference', 'Differenz akzeptieren'),
                    onTap: () => _performRowAction(
                      area: area,
                      accountId: accountId,
                      monthKey: monthKey,
                      entryId: isReceipt ? null : item['id']?.toString(),
                      receiptId: isReceipt ? item['id']?.toString() : null,
                      action: 'accept_difference',
                    ),
                  ),
                ],
              ],
            ),
          ],
        ],
      ),
    );
  }

  Future<void> _askWithMessageDialog({
    required String title,
    required Future<void> Function(String msg) onSend,
  }) async {
    final ctrl = TextEditingController();
    final msg = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.surface,
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
        content: TextField(
          controller: ctrl,
          maxLength: 500,
          maxLines: 2,
          decoration: InputDecoration(
            hintText: _t('Optional message to client...', 'Optionale Nachricht an Mandant...'),
            border: const OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: Text(_t('Cancel', 'Abbrechen'))),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, ctrl.text.trim()),
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white),
            child: Text(_t('Send', 'Senden')),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (msg != null) await onSend(msg);
  }

  Widget _smallActionBtn({required String label, required VoidCallback onTap}) {
    return InkWell(
      onTap: _busy ? null : onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: AppColors.border),
        ),
        child: Text(
          label,
          style: const TextStyle(color: AppColors.textPrimary, fontSize: 11, fontWeight: FontWeight.w600),
        ),
      ),
    );
  }

  Widget _buildTabBar({
    required List<String> tabs,
    required int selectedIndex,
    required ValueChanged<int> onSelect,
  }) {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: List.generate(tabs.length, (i) {
          final active = i == selectedIndex;
          return Expanded(
            child: InkWell(
              onTap: () => onSelect(i),
              borderRadius: BorderRadius.circular(8),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 8),
                decoration: BoxDecoration(
                  color: active ? AppColors.primary : Colors.transparent,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  tabs[i],
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: active ? Colors.white : AppColors.textSecondary,
                    fontWeight: FontWeight.w600,
                    fontSize: 13,
                  ),
                ),
              ),
            ),
          );
        }),
      ),
    );
  }

  Widget _buildBreadcrumb(List<_BreadcrumbPart> parts) {
    return Wrap(
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 6,
      children: [
        for (int i = 0; i < parts.length; i++) ...[
          if (i > 0) const Text('›', style: TextStyle(color: AppColors.textTertiary)),
          InkWell(
            onTap: parts[i].onTap,
            child: Text(
              parts[i].label,
              style: TextStyle(
                color: parts[i].onTap != null ? AppColors.primary : AppColors.textPrimary,
                fontWeight: parts[i].onTap != null ? FontWeight.w600 : FontWeight.w700,
                fontSize: 13,
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class _BreadcrumbPart {
  final String label;
  final VoidCallback? onTap;
  const _BreadcrumbPart(this.label, this.onTap);
}
