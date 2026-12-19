import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/appointment_time.dart';
import 'book_appointment_screen.dart';

/// Client: own appointments with FinTax – tabs "Upcoming" and "History", plus booking.
class AppointmentsScreen extends StatefulWidget {
  final UserModel user;
  const AppointmentsScreen({super.key, required this.user});

  @override
  State<AppointmentsScreen> createState() => _AppointmentsScreenState();
}

class _AppointmentsScreenState extends State<AppointmentsScreen> {
  bool _loading = true;
  bool _failed = false;
  List<Map<String, dynamic>> _upcoming = [];
  List<Map<String, dynamic>> _past = [];

  String t(String en, String de) => AppointmentTime.t(en, de);

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _failed = false;
    });
    final data = await ApiService.fetchAppointments(clientId: widget.user.id);
    if (!mounted) return;
    List<Map<String, dynamic>> list(dynamic v) =>
        v is List ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : <Map<String, dynamic>>[];
    setState(() {
      _loading = false;
      _failed = data == null;
      _upcoming = list(data?['upcoming']);
      _past = list(data?['past']);
    });
  }

  Future<void> _openBooking() async {
    final booked = await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => BookAppointmentScreen(user: widget.user)),
    );
    if (booked == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, _, __) => ValueListenableBuilder<AppointmentTimeZone>(
        valueListenable: AppointmentTime.zone,
        builder: (context, _, __) => DefaultTabController(
          length: 2,
          child: Scaffold(
            backgroundColor: AppColors.background,
            appBar: AppBar(
              backgroundColor: AppColors.surface,
              foregroundColor: AppColors.textPrimary,
              elevation: 0,
              title: Text(t('Appointments', 'Termine'), style: const TextStyle(fontWeight: FontWeight.w800)),
              bottom: TabBar(
                labelColor: AppColors.primary,
                unselectedLabelColor: AppColors.textSecondary,
                indicatorColor: AppColors.primary,
                labelStyle: const TextStyle(fontWeight: FontWeight.w700),
                tabs: [
                  Tab(text: '${t('Upcoming', 'Anstehend')} (${_upcoming.length})'),
                  Tab(text: '${t('History', 'Verlauf')} (${_past.length})'),
                ],
              ),
            ),
            body: _loading
                ? const Center(child: CircularProgressIndicator(color: AppColors.primary))
                : TabBarView(children: [_buildUpcoming(), _buildHistory()]),
          ),
        ),
      ),
    );
  }

  Widget _errorBox() => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: AppColors.redBox, borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          const Icon(Icons.wifi_off_rounded, color: AppColors.redText, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(t('Appointments could not be loaded. Pull down to try again.',
                    'Termine konnten nicht geladen werden. Zum Aktualisieren nach unten ziehen.'),
                style: const TextStyle(color: AppColors.redText, fontSize: 13)),
          ),
        ]),
      );

  Widget _buildUpcoming() {
    final next = _upcoming.isNotEmpty ? _upcoming.first : null;
    final rest = _upcoming.length > 1 ? _upcoming.sublist(1) : <Map<String, dynamic>>[];
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          if (_failed) ...[_errorBox(), const SizedBox(height: 14)],
          if (next != null) ...[
            _sectionTitle(t('Next appointment', 'Nächster Termin')),
            _NextAppointmentCard(item: next),
            const SizedBox(height: 16),
          ],
          _BookCard(onTap: _openBooking),
          const SizedBox(height: 20),
          _sectionTitle(t('Upcoming appointments', 'Anstehende Termine')),
          if (rest.isEmpty)
            _emptyText(next == null
                ? t('No appointments yet. Book your first appointment above.',
                    'Noch keine Termine. Buchen Sie oben Ihren ersten Termin.')
                : t('No further appointments.', 'Keine weiteren Termine.'))
          else
            ...rest.map((a) => _AppointmentTile(item: a)),
          const SizedBox(height: 20),
          const _TimeZoneSelector(),
        ],
      ),
    );
  }

  Widget _buildHistory() {
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          if (_failed) ...[_errorBox(), const SizedBox(height: 14)],
          _sectionTitle(t('Past appointments', 'Vergangene Termine')),
          if (_past.isEmpty)
            _emptyText(t('No past appointments.', 'Keine vergangenen Termine.'))
          else
            ..._past.map((a) => _AppointmentTile(item: a, past: true)),
          const SizedBox(height: 20),
          const _TimeZoneSelector(),
        ],
      ),
    );
  }

  Widget _sectionTitle(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Text(text,
            style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w800)),
      );

  Widget _emptyText(String text) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.border),
        ),
        child: Text(text, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
      );
}

// ---------------- widgets ----------------

String _t(String en, String de) => AppointmentTime.t(en, de);

class _StatusInfo {
  final String label;
  final Color bg;
  final Color fg;
  const _StatusInfo(this.label, this.bg, this.fg);
}

_StatusInfo _statusInfo(String status, {bool past = false}) {
  switch (status) {
    case 'requested':
      return past
          ? _StatusInfo(_t('Not confirmed', 'Nicht bestätigt'), AppColors.borderLight, AppColors.textSecondary)
          : _StatusInfo(_t('Requested – FinTax will confirm shortly', 'Angefragt – FinTax bestätigt in Kürze'),
              AppColors.yellowBox, AppColors.yellowIcon);
    case 'proposed':
      return _StatusInfo(_t('New time proposed by FinTax', 'Neue Zeit von FinTax vorgeschlagen'), AppColors.blueBox,
          AppColors.blueIcon);
    default:
      return past
          ? _StatusInfo(_t('Done', 'Erledigt'), AppColors.borderLight, AppColors.textSecondary)
          : _StatusInfo(_t('Confirmed', 'Bestätigt'), AppColors.greenBox, AppColors.greenIcon);
  }
}

IconData _typeIcon(String type) {
  switch (type) {
    case 'Video':
      return Icons.videocam_rounded;
    case 'Phone':
      return Icons.phone_rounded;
    default:
      return Icons.apartment_rounded;
  }
}

String _whenLabel(Map<String, dynamic> a) {
  final start = AppointmentTime.local('${a['start_utc'] ?? ''}', berlin: '${a['start_berlin'] ?? ''}');
  final end = AppointmentTime.local('${a['end_utc'] ?? ''}', berlin: '${a['end_berlin'] ?? ''}');
  if (start == null) return '';
  return end != null
      ? '${AppointmentTime.dateTimeLabel(start)} – ${AppointmentTime.hm(end)}'
      : AppointmentTime.dateTimeLabel(start);
}

String _peopleLabel(Map<String, dynamic> a) {
  final people = (a['people'] is List) ? (a['people'] as List).map((e) => '$e').where((e) => e.isNotEmpty).toList() : <String>[];
  return people.isEmpty ? '' : '${_t('with', 'mit')} ${people.join(', ')}';
}

class _StatusChip extends StatelessWidget {
  final _StatusInfo info;
  const _StatusChip(this.info);

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(color: info.bg, borderRadius: BorderRadius.circular(20)),
        child: Text(info.label, style: TextStyle(color: info.fg, fontSize: 12, fontWeight: FontWeight.w700)),
      );
}

class _NextAppointmentCard extends StatelessWidget {
  final Map<String, dynamic> item;
  const _NextAppointmentCard({required this.item});

  @override
  Widget build(BuildContext context) {
    final type = '${item['type'] ?? ''}';
    final location = '${item['location_or_link'] ?? ''}'.trim();
    final people = _peopleLabel(item);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.primary,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(12)),
              child: Icon(_typeIcon(type), color: Colors.white),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text('${item['title'] ?? ''}',
                  style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800)),
            ),
          ]),
          const SizedBox(height: 12),
          Text('${_whenLabel(item)} · ${AppointmentTime.typeLabel(type)}',
              style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w600)),
          if (people.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(people, style: TextStyle(color: Colors.white.withValues(alpha: 0.85), fontSize: 13)),
          ],
          if (location.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(location, style: TextStyle(color: Colors.white.withValues(alpha: 0.85), fontSize: 13)),
          ],
          const SizedBox(height: 12),
          _StatusChip(_statusInfo('${item['status'] ?? ''}')),
        ],
      ),
    );
  }
}

class _BookCard extends StatelessWidget {
  final VoidCallback onTap;
  const _BookCard({required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: AppColors.emeraldBox, borderRadius: BorderRadius.circular(12)),
              child: const Icon(Icons.add_rounded, color: AppColors.emeraldIcon, size: 26),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(_t('Book an appointment', 'Termin buchen'),
                    style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 3),
                Text(_t('Free times at the office, by video or phone', 'Freie Zeiten im Büro, per Video oder Telefon'),
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
              ]),
            ),
            const Icon(Icons.chevron_right_rounded, color: AppColors.textTertiary),
          ]),
        ),
      ),
    );
  }
}

class _AppointmentTile extends StatelessWidget {
  final Map<String, dynamic> item;
  final bool past;
  const _AppointmentTile({required this.item, this.past = false});

  @override
  Widget build(BuildContext context) {
    final type = '${item['type'] ?? ''}';
    final people = _peopleLabel(item);
    final note = '${item['note'] ?? ''}'.trim();
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(
            color: past ? AppColors.borderLight : AppColors.primaryLight,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(_typeIcon(type), color: past ? AppColors.textTertiary : AppColors.primary, size: 20),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${item['title'] ?? ''}',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w700)),
            const SizedBox(height: 3),
            Text('${_whenLabel(item)} · ${AppointmentTime.typeLabel(type)}',
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
            if (people.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text(people, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
              ),
            if (note.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text('"$note"',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: AppColors.textTertiary, fontSize: 12, fontStyle: FontStyle.italic)),
              ),
            const SizedBox(height: 8),
            _StatusChip(_statusInfo('${item['status'] ?? ''}', past: past)),
          ]),
        ),
      ]),
    );
  }
}

/// "Times in your time zone: Germany ▾"
class _TimeZoneSelector extends StatelessWidget {
  const _TimeZoneSelector();

  @override
  Widget build(BuildContext context) => const AppointmentTimeZoneSelector();
}

class AppointmentTimeZoneSelector extends StatelessWidget {
  const AppointmentTimeZoneSelector({super.key});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<AppointmentTimeZone>(
      valueListenable: AppointmentTime.zone,
      builder: (context, zone, _) => Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Icon(Icons.public_rounded, size: 16, color: AppColors.textSecondary),
          const SizedBox(width: 6),
          Text('${_t('Times in your time zone', 'Zeiten in Ihrer Zeitzone')}: ',
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
          DropdownButton<AppointmentTimeZone>(
            value: zone,
            isDense: true,
            underline: const SizedBox.shrink(),
            style: const TextStyle(color: AppColors.primary, fontSize: 13, fontWeight: FontWeight.w700),
            items: AppointmentTimeZone.values
                .map((z) => DropdownMenuItem(value: z, child: Text(AppointmentTime.zoneLabel(z))))
                .toList(),
            onChanged: (z) {
              if (z != null) AppointmentTime.zone.value = z;
            },
          ),
        ],
      ),
    );
  }
}
