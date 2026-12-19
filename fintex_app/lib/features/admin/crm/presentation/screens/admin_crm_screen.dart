import 'package:flutter/material.dart';

import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../services/api_service.dart';
import '../../models/admin_crm_model.dart';

class AdminCrmScreen extends StatefulWidget {
  final String? initialClientId;
  final String? initialClientName;

  const AdminCrmScreen({
    super.key,
    this.initialClientId,
    this.initialClientName,
  });

  @override
  State<AdminCrmScreen> createState() => _AdminCrmScreenState();
}

class _AdminCrmScreenState extends State<AdminCrmScreen> {
  List<CrmClientListItemModel> _clients = [];
  CrmClientDetailModel? _detail;
  String? _selectedClientId;
  String _search = '';
  String _channelFilter = 'all';
  bool _loadingList = true;
  bool _loadingDetail = false;

  @override
  void initState() {
    super.initState();
    _selectedClientId = widget.initialClientId;
    _loadList();
  }

  Future<void> _loadList() async {
    setState(() => _loadingList = true);
    final list = await ApiService.getAdminCrmClients();
    if (!mounted) return;
    setState(() {
      _clients = list ?? [];
      _loadingList = false;
    });
    if (_selectedClientId != null) {
      _loadDetail(_selectedClientId!);
    } else if (_clients.isNotEmpty) {
      _selectedClientId = _clients.first.clientId;
      _loadDetail(_selectedClientId!);
    }
  }

  Future<void> _loadDetail(String clientId) async {
    setState(() => _loadingDetail = true);
    final res = await ApiService.getAdminCrmDetail(clientId);
    if (!mounted) return;
    setState(() {
      _detail = res;
      _loadingDetail = false;
    });
  }

  Future<void> _markFollowUpDone(CrmFollowUpModel fu, bool isDe) async {
    if (_detail == null) return;
    final updated = await ApiService.markAdminCrmFollowUpDone(_detail!.clientId, fu.id);
    if (!mounted) return;
    if (updated != null) {
      setState(() => _detail = updated);
      AppSnackbar.success(
        context,
        isDe ? 'Wiedervorlage erledigt' : 'Follow-up marked done',
      );
      _loadList();
    }
  }

  void _openActionDialog(String type, bool isDe) {
    if (_detail == null) return;
    final titleCtrl = TextEditingController();
    final bodyCtrl = TextEditingController();
    final roleCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    String selectedContactId = _detail!.contacts.isNotEmpty ? _detail!.contacts.first.id : '';
    bool waConsent = true;
    bool saving = false;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final selectedContact = _detail!.contacts
                .where((c) => c.id == selectedContactId)
                .firstOrNull;
            final waBlocked =
                type == 'whatsapp' && selectedContact != null && !selectedContact.whatsappConsent;

            return Padding(
              padding: EdgeInsets.fromLTRB(
                18,
                16,
                18,
                MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      type == 'call'
                          ? (isDe ? '📞 Anruf erfassen' : '📞 Log call')
                          : type == 'email'
                              ? (isDe ? '✉️ E-Mail schreiben' : '✉️ Write email')
                              : type == 'whatsapp'
                                  ? (isDe ? '💬 WhatsApp senden' : '💬 Send WhatsApp')
                                  : type == 'note'
                                      ? (isDe ? '📝 Notiz hinzufügen' : '📝 Add note')
                                      : type == 'followup'
                                          ? (isDe ? '⏰ Wiedervorlage' : '⏰ New follow-up')
                                          : (isDe ? '+ Kontakt hinzufügen' : '+ Add contact'),
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 16.5,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 12),
                    if (type == 'contact') ...[
                      _sheetField(titleCtrl, isDe ? 'Name *' : 'Name *'),
                      const SizedBox(height: 8),
                      _sheetField(roleCtrl, isDe ? 'Rolle' : 'Role (e.g. Managing director)'),
                      const SizedBox(height: 8),
                      _sheetField(phoneCtrl, isDe ? 'Telefon' : 'Phone'),
                      const SizedBox(height: 8),
                      _sheetField(emailCtrl, 'Email'),
                      const SizedBox(height: 6),
                      SwitchListTile.adaptive(
                        contentPadding: EdgeInsets.zero,
                        title: Text(
                          isDe ? 'WhatsApp-Einwilligung' : 'WhatsApp consent granted',
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                        ),
                        value: waConsent,
                        onChanged: (v) => setSheetState(() => waConsent = v),
                      ),
                    ] else ...[
                      if (type != 'note' && type != 'followup' && _detail!.contacts.isNotEmpty) ...[
                        DropdownButtonFormField<String>(
                          initialValue: selectedContactId,
                          decoration: InputDecoration(
                            labelText: isDe ? 'Kontakt' : 'Contact',
                            isDense: true,
                            filled: true,
                            fillColor: AppColors.background,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                          items: _detail!.contacts
                              .map((c) => DropdownMenuItem(
                                    value: c.id,
                                    child: Text('${c.name} (${c.role})'),
                                  ))
                              .toList(),
                          onChanged: (v) {
                            if (v != null) setSheetState(() => selectedContactId = v);
                          },
                        ),
                        const SizedBox(height: 10),
                      ],
                      if (waBlocked)
                        Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFEF2F2),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFFFCA5A5)),
                          ),
                          child: Text(
                            isDe
                                ? 'Keine WhatsApp-Einwilligung für diesen Kontakt!'
                                : 'WhatsApp consent is "no" for this contact. Sending blocked.',
                            style: const TextStyle(
                              color: Color(0xFFB91C1C),
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      _sheetField(
                        titleCtrl,
                        type == 'email'
                            ? (isDe ? 'Betreff *' : 'Subject *')
                            : (isDe ? 'Nachricht / Zusammenfassung *' : 'Summary / Message *'),
                      ),
                      if (type == 'email') ...[
                        const SizedBox(height: 8),
                        _sheetField(bodyCtrl, isDe ? 'Nachricht' : 'Email text', maxLines: 3),
                      ],
                    ],
                    const SizedBox(height: 14),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton(
                        onPressed: saving || waBlocked
                            ? null
                            : () async {
                                if (titleCtrl.text.trim().isEmpty) return;
                                setSheetState(() => saving = true);

                                String subPath = 'actions';
                                Map<String, dynamic> payload = {};
                                if (type == 'contact') {
                                  subPath = 'contacts';
                                  payload = {
                                    'name': titleCtrl.text.trim(),
                                    'role': roleCtrl.text.trim(),
                                    'phone': phoneCtrl.text.trim(),
                                    'email': emailCtrl.text.trim(),
                                    'whatsapp_consent': waConsent,
                                  };
                                } else if (type == 'followup') {
                                  subPath = 'followups';
                                  final due = DateTime.now()
                                      .add(const Duration(days: 2))
                                      .toIso8601String()
                                      .substring(0, 10);
                                  payload = {
                                    'text': titleCtrl.text.trim(),
                                    'due_date': due,
                                    'assignee': 'M. Niazi',
                                  };
                                } else {
                                  payload = {
                                    'channel': type,
                                    'contact_id': selectedContactId.isNotEmpty ? selectedContactId : null,
                                    'title': titleCtrl.text.trim(),
                                    'body': bodyCtrl.text.trim().isNotEmpty ? bodyCtrl.text.trim() : null,
                                    'actor': 'M. Niazi',
                                  };
                                }

                                final res = await ApiService.postAdminCrmAction(
                                  _detail!.clientId,
                                  subPath,
                                  payload,
                                );
                                if (!ctx.mounted) return;
                                if (res['ok'] == true && res['detail'] is CrmClientDetailModel) {
                                  Navigator.pop(ctx);
                                  if (mounted) {
                                    setState(() => _detail = res['detail'] as CrmClientDetailModel);
                                    AppSnackbar.success(context, isDe ? 'Gespeichert' : 'Saved to CRM');
                                    _loadList();
                                  }
                                } else {
                                  setSheetState(() => saving = false);
                                  if (mounted) {
                                    AppSnackbar.error(context, res['error']?.toString() ?? AppSnackbar.tr('Failed', 'Fehlgeschlagen'));
                                  }
                                }
                              },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF10B981),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        child: Text(
                          saving ? '...' : (isDe ? 'Speichern' : 'Save'),
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Widget _sheetField(TextEditingController ctrl, String label, {int maxLines = 1}) {
    return TextField(
      controller: ctrl,
      maxLines: maxLines,
      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
      decoration: InputDecoration(
        labelText: label,
        isDense: true,
        filled: true,
        fillColor: AppColors.background,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final d = _detail;
        final filteredClients = _clients.where((c) {
          final q = _search.trim().toLowerCase();
          if (q.isEmpty) return true;
          return c.name.toLowerCase().contains(q) || c.clientNumber.toLowerCase().contains(q);
        }).toList();

        final timeline = (d?.timeline ?? []).where((t) {
          if (_channelFilter == 'all') return true;
          return t.channel == _channelFilter;
        }).toList();

        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.surface,
            elevation: 0,
            scrolledUnderElevation: 0,
            automaticallyImplyLeading: widget.initialClientId != null,
            iconTheme: const IconThemeData(color: AppColors.textPrimary),
            title: Text(
              d != null ? 'CRM – ${d.name}' : 'CRM',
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
                onPressed: _loadList,
                icon: const Icon(Icons.refresh_rounded, color: AppColors.textPrimary),
              ),
            ],
            bottom: const PreferredSize(
              preferredSize: Size.fromHeight(1),
              child: Divider(height: 1, color: AppColors.border),
            ),
          ),
          body: RefreshIndicator(
            onRefresh: _loadList,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
              padding: const EdgeInsets.fromLTRB(14, 14, 14, 32),
              children: [
                // Horizontal Client Switcher + Search
                TextField(
                  onChanged: (v) => setState(() => _search = v),
                  style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                  decoration: InputDecoration(
                    hintText: isDe ? 'Mandant suchen...' : 'Search client: name or no.',
                    prefixIcon: const Icon(Icons.search_rounded, size: 18),
                    isDense: true,
                    filled: true,
                    fillColor: AppColors.surface,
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
                const SizedBox(height: 10),

                if (!_loadingList && filteredClients.isNotEmpty)
                  SizedBox(
                    height: 40,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: filteredClients.length,
                      separatorBuilder: (_, _) => const SizedBox(width: 8),
                      itemBuilder: (ctx, i) {
                        final c = filteredClients[i];
                        final active = _selectedClientId == c.clientId;
                        return InkWell(
                          onTap: () {
                            setState(() => _selectedClientId = c.clientId);
                            _loadDetail(c.clientId);
                          },
                          borderRadius: BorderRadius.circular(20),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            decoration: BoxDecoration(
                              color: active ? AppColors.primary : AppColors.surface,
                              borderRadius: BorderRadius.circular(20),
                              border: Border.all(
                                color: active ? AppColors.primary : AppColors.border,
                              ),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  '${c.clientNumber} · ${c.name}',
                                  style: TextStyle(
                                    color: active ? Colors.white : AppColors.textPrimary,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                if (c.dueFollowUpsCount > 0) ...[
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFFDC2626),
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                    child: Text(
                                      '${c.dueFollowUpsCount}',
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 10,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                  ),

                const SizedBox(height: 12),

                if (_loadingDetail && d == null)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 40),
                    child: Center(child: CircularProgressIndicator()),
                  )
                else if (d != null) ...[
                  // Quick Action Buttons
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    physics: const BouncingScrollPhysics(),
                    child: Row(
                      children: [
                        _actionPill(Icons.phone_outlined, isDe ? 'Anruf' : 'Call', const Color(0xFFFDF2F8), const Color(0xFFBE185D), () => _openActionDialog('call', isDe)),
                        _actionPill(Icons.mail_outline, 'Email', AppColors.blueBox, AppColors.blueIcon, () => _openActionDialog('email', isDe)),
                        _actionPill(Icons.chat_bubble_outline, 'WhatsApp', AppColors.emeraldBox, AppColors.emeraldIcon, () => _openActionDialog('whatsapp', isDe)),
                        _actionPill(Icons.sticky_note_2_outlined, isDe ? 'Notiz' : 'Note', AppColors.orangeBox, AppColors.orangeIcon, () => _openActionDialog('note', isDe)),
                        _actionPill(Icons.alarm_add_outlined, isDe ? 'Wiedervorlage' : 'Follow-up', const Color(0xFFFEF2F2), const Color(0xFFB91C1C), () => _openActionDialog('followup', isDe)),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Contacts Card
                  Container(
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
                              isDe ? 'Kontakte' : 'Contacts',
                              style: const TextStyle(color: AppColors.textPrimary, fontSize: 14.5, fontWeight: FontWeight.w900),
                            ),
                            TextButton(
                              onPressed: () => _openActionDialog('contact', isDe),
                              child: Text('+ ${isDe ? "Kontakt" : "Contact"}', style: const TextStyle(fontWeight: FontWeight.w800)),
                            ),
                          ],
                        ),
                        ...d.contacts.map((ct) => Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('${ct.name} · ${ct.role}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                                  if (ct.phone.isNotEmpty)
                                    Text(ct.phone, style: const TextStyle(color: AppColors.blueIcon, fontSize: 12, fontWeight: FontWeight.w600)),
                                  if (ct.email.isNotEmpty)
                                    Text(ct.email, style: const TextStyle(color: AppColors.blueIcon, fontSize: 12, fontWeight: FontWeight.w600)),
                                  Text(
                                    'WhatsApp ${isDe ? "Einwilligung" : "consent"}: ${ct.whatsappConsent ? (isDe ? "ja" : "yes") : (isDe ? "nein" : "no")}',
                                    style: TextStyle(
                                      color: ct.whatsappConsent ? AppColors.emeraldIcon : AppColors.textTertiary,
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                            )),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Follow-ups Card
                  if (d.followUps.isNotEmpty) ...[
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${isDe ? "Wiedervorlagen" : "Follow-ups"} (${d.followUps.length})',
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14.5, fontWeight: FontWeight.w900),
                          ),
                          const SizedBox(height: 8),
                          ...d.followUps.map((fu) => Container(
                                margin: const EdgeInsets.only(bottom: 8),
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: fu.isOverdue ? const Color(0xFFFEF2F2) : AppColors.background,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: fu.isOverdue ? const Color(0xFFFCA5A5) : AppColors.border),
                                ),
                                child: Row(
                                  children: [
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            fu.text,
                                            style: TextStyle(
                                              color: fu.isOverdue ? const Color(0xFFB91C1C) : AppColors.textPrimary,
                                              fontSize: 13,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                          Text(
                                            '${fu.assignee} · ${fu.dueDisplay}',
                                            style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5),
                                          ),
                                        ],
                                      ),
                                    ),
                                    TextButton(
                                      onPressed: () => _markFollowUpDone(fu, isDe),
                                      child: Text(isDe ? 'Erledigt' : 'Done', style: const TextStyle(fontWeight: FontWeight.w800)),
                                    ),
                                  ],
                                ),
                              )),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],

                  // Timeline Card
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Timeline',
                          style: TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w900),
                        ),
                        const SizedBox(height: 8),
                        SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          child: Row(
                            children: [
                              _tlFilterPill('all', isDe ? 'Alle' : 'All'),
                              _tlFilterPill('call', isDe ? 'Anruf' : 'Call'),
                              _tlFilterPill('email', 'Email'),
                              _tlFilterPill('whatsapp', 'WhatsApp'),
                              _tlFilterPill('note', isDe ? 'Notiz' : 'Note'),
                              _tlFilterPill('app_item', 'App'),
                              _tlFilterPill('invoice', isDe ? 'Rechnung' : 'Invoice'),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),
                        ...timeline.map((item) => Container(
                              margin: const EdgeInsets.only(bottom: 8),
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: AppColors.background,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: AppColors.border),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    '${item.timestampDisplay} · ${item.channel}${item.contactName != null ? " · ${item.contactName}" : ""} · ${item.actor}',
                                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 11, fontWeight: FontWeight.w600),
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    item.title,
                                    style: const TextStyle(color: AppColors.textPrimary, fontSize: 13, fontWeight: FontWeight.w800),
                                  ),
                                  if (item.body != null && item.body!.isNotEmpty)
                                    Text(
                                      item.body!,
                                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                                    ),
                                  if (item.tag != null) ...[
                                    const SizedBox(height: 4),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                      decoration: BoxDecoration(
                                        color: AppColors.borderLight,
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: Text(
                                        item.tag!,
                                        style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            )),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _actionPill(IconData icon, String label, Color bg, Color fg, VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(11),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(11),
            border: Border.all(color: fg.withValues(alpha: 0.25)),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 15, color: fg),
              const SizedBox(width: 5),
              Text(label, style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w800)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _tlFilterPill(String key, String label) {
    final active = _channelFilter == key;
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: InkWell(
        onTap: () => setState(() => _channelFilter = key),
        borderRadius: BorderRadius.circular(16),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: active ? AppColors.textPrimary : AppColors.background,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: active ? AppColors.textPrimary : AppColors.border),
          ),
          child: Text(
            label,
            style: TextStyle(
              color: active ? Colors.white : AppColors.textPrimary,
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ),
    );
  }
}
