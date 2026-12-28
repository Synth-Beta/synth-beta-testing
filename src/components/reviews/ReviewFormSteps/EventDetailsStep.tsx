import { showDate, showYmd } from '@synth/shared';
import React from 'react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Calendar, X } from 'lucide-react';
import { ArtistSearchBox } from '@/components/ArtistSearchBox';
import { VenueSearchBox } from '@/components/VenueSearchBox';
import type { Artist } from '@/types/concertSearch';
import type { VenueSearchResult } from '@/services/unifiedVenueSearchService';
import type { ReviewFormData } from '@/hooks/useReviewForm';
import { supabase } from '@/integrations/supabase/client';
import { searchPastEventsForReview } from '@synth/shared';
import { todayLocalYmd } from '@/utils/localYmd';

interface EventDetailsStepProps {
  formData: ReviewFormData;
  errors: Record<string, string>;
  onUpdateFormData: (updates: Partial<ReviewFormData>) => void;
  onClose?: () => void;
}

export function EventDetailsStep({ formData, errors, onUpdateFormData, onClose }: EventDetailsStepProps) {
  // Quick event search (Supabase backed)
  const [eventQuery, setEventQuery] = React.useState('');
  const [eventResults, setEventResults] = React.useState<Array<any>>([]);
  const [eventLoading, setEventLoading] = React.useState(false);
  const [showEventResults, setShowEventResults] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const handler = setTimeout(async () => {
      if (eventQuery.trim().length < 2) { setEventResults([]); setShowEventResults(false); return; }
      try {
        setEventLoading(true);
        const rows = await searchPastEventsForReview(supabase, eventQuery, { limit: 12 });
        if (cancelled) return;
        setEventResults(rows);
        setShowEventResults(true);
      } finally {
        if (!cancelled) setEventLoading(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(handler); };
  }, [eventQuery]);

  const applyEventSelection = async (ev: any) => {
    const eventDate = showYmd(ev?.event_date);
    // Support both normalized and legacy column names
    const artistName = ev?.artist_name_normalized || ev?.artist_name;
    const selectedArtist = artistName ? ({ id: ev.artist_id || `manual-${artistName}`, name: artistName, is_from_database: !!ev.artist_id } as any) : null;
    
    // For venue, we need to find the actual venue record to get the correct ID
    let selectedVenue = null;
    const venueName = ev?.venue_name_normalized || ev?.venue_name;
    if (venueName) {
      try {
        // First try to find by venue_id from the event
        if (ev.venue_id) {
          const { data: venueData } = await supabase
            .from('venues')
            .select('id, name, identifier')
            .eq('id', ev.venue_id)
            .single();
          
          if (venueData) {
            selectedVenue = {
              id: venueData.id,
              name: venueData.name,
              identifier: venueData.identifier,
              is_from_database: true
            } as any;
          }
        }
        
        // Fallback: if no venue found, create a manual venue entry
        if (!selectedVenue) {
          selectedVenue = {
            id: ev.venue_id || `manual-${venueName}`,
            name: venueName,
            is_from_database: !!ev.venue_id
          } as any;
        }
      } catch (error) {
        console.error('Error looking up venue:', error);
        // Fallback to manual venue (use normalized column name)
        const fallbackVenueName = (ev as any)?.venue_name_normalized || ev?.venue_name || 'Unknown Venue';
        selectedVenue = {
          id: ev.venue_id || `manual-${fallbackVenueName}`,
          name: fallbackVenueName,
          is_from_database: false
        } as any;
      }
    }
    
    const updates: Partial<ReviewFormData> = { reviewType: 'event' } as any;
    if (selectedArtist) (updates as any).selectedArtist = selectedArtist;
    if (selectedVenue) (updates as any).selectedVenue = selectedVenue;
    if (eventDate) (updates as any).eventDate = eventDate;
    onUpdateFormData(updates);
    setShowEventResults(false);
    if (selectedArtist) setArtistLocked(true);
    if (selectedVenue) setVenueLocked(true);
  };

  const handleArtistSelect = (artist: Artist) => {
    console.log('🎵 Artist selected in EventDetailsStep:', {
      name: artist.name,
      id: artist.id,
    });
    onUpdateFormData({ selectedArtist: artist });
    // Lock immediately to prevent race condition
    setArtistLocked(true);
  };

  const handleVenueSelect = (venue: VenueSearchResult) => {
    console.log('🎯 Venue selected in EventDetailsStep:', {
      name: venue.name,
      id: venue.id,
      is_from_database: venue.is_from_database,
      identifier: venue.identifier,
    });
    console.log('🎯 Before update - formData.selectedVenue:', formData.selectedVenue);
    console.log('🎯 Before update - venueLocked:', venueLocked);
    
    onUpdateFormData({ selectedVenue: venue });
    
    console.log('🎯 After update - setting venueLocked to true');
    // Lock immediately to prevent race condition
    setVenueLocked(true);
  };

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onUpdateFormData({ eventDate: e.target.value });
  };

  const [artistLocked, setArtistLocked] = React.useState(!!formData.selectedArtist);
  const [venueLocked, setVenueLocked] = React.useState(!!formData.selectedVenue);
  
  console.log('🎵 EventDetailsStep: Debug:', {
    hasSelectedArtist: !!formData.selectedArtist,
    artistLocked,
    shouldShowButton: !formData.selectedArtist || !artistLocked,
    hasSetlist: !!formData.selectedSetlist
  });

  React.useEffect(() => {
    // When artist is selected, lock it (don't allow changing when editing)
    if (formData.selectedArtist) {
      setArtistLocked(true);
    } else {
      setArtistLocked(false);
    }
  }, [formData.selectedArtist]);

  React.useEffect(() => {
    // When venue is selected, lock it
    if (formData.selectedVenue) {
      setVenueLocked(true);
    } else {
      setVenueLocked(false);
    }
  }, [formData.selectedVenue]);

  return (
    <div className="space-y-6">
      {/* Quick Event Search with inline close */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-medium">Quick search existing event (optional)</Label>
          {onClose && (
            <Button variant="ghost" size="sm" onClick={onClose} className="h-8 w-8 p-0" aria-label="Close">
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="relative">
          <Input
            placeholder="Search by artist, event title, or venue..."
            aria-label="Quick search existing event"
            value={eventQuery}
            onChange={(e) => setEventQuery(e.target.value)}
            onFocus={() => { if (eventResults.length > 0) setShowEventResults(true); }}
          />
          {showEventResults && (eventResults.length > 0 || eventLoading || eventQuery.trim().length >= 2) && (
            <div className="absolute z-20 mt-1 w-full max-h-64 overflow-auto rounded-md border shadow" style={{ background: 'var(--neutral-0)', borderColor: 'var(--neutral-200)' }}>
              {eventLoading && (
                <div className="px-3 py-2 text-sm text-muted-foreground">Searching…</div>
              )}
              {!eventLoading && eventResults.length === 0 && (
                <div className="px-3 py-2 text-sm text-muted-foreground">
                  No past shows found — add the artist and venue below instead.
                </div>
              )}
              {!eventLoading && eventResults.map(ev => {
                return (
                  <button
                    key={ev.id}
                    type="button"
                    className="w-full text-left px-3 py-2 text-sm hover:bg-[var(--neutral-100)]"
                    onClick={() => applyEventSelection(ev)}
                  >
                    <div className="font-medium" style={{ color: 'var(--neutral-900)' }}>{ev.title || `${(ev as any).artist_name_normalized || ev.artist_name || 'Artist'} @ ${(ev as any).venue_name_normalized || ev.venue_name || 'Venue'}`}</div>
                    <div className="text-xs" style={{ color: 'var(--neutral-600)' }}>
                      {(ev as any).venue_name_normalized || ev.venue_name || 'Venue'} · {(showDate(ev.event_date) ?? new Date(NaN)).toLocaleDateString()}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <p className="text-sm" style={{ color: 'var(--neutral-600)' }}>Or add it yourself</p>
      {/* Horizontal row: Artist, Venue, Date */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
        <div className="space-y-2">
          <Label htmlFor="artist" className="text-sm font-medium">Artist or Band *</Label>
          {!formData.selectedArtist || !artistLocked ? (
            <ArtistSearchBox
              onArtistSelect={handleArtistSelect}
              placeholder="Search for an artist or band..."
              className="w-full"
              hideClearButton={!!formData.selectedArtist}
            />
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between p-3 rounded-lg" style={{ background: 'var(--neutral-0)', border: '1px solid var(--neutral-200)' }}>
                <div>
                  <p className="text-sm font-medium" style={{ color: 'var(--neutral-900)' }}>{formData.selectedArtist.name}</p>
                </div>
                <button
                  type="button"
                  className="text-base leading-none px-1" style={{ color: 'var(--neutral-600)' }}
                  onClick={() => { onUpdateFormData({ selectedArtist: null }); setArtistLocked(false); }}
                  aria-label="Clear selected artist"
                >
                  ×
                </button>
              </div>
            </div>
          )}
          {errors.selectedArtist && (
            <p className="text-sm text-red-600">{errors.selectedArtist}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="venue" className="text-sm font-medium">Venue *</Label>
          {(() => {
            console.log('🎯 Venue render check:', {
              hasSelectedVenue: !!formData.selectedVenue,
              venueLocked,
              selectedVenueName: formData.selectedVenue?.name,
              shouldShowSearch: !formData.selectedVenue || !venueLocked
            });
            return null;
          })()}
          {!formData.selectedVenue || !venueLocked ? (
            <VenueSearchBox
              onVenueSelect={handleVenueSelect}
              placeholder="Search for a venue..."
              className="w-full"
              hideClearButton={!!formData.selectedVenue}
            />
          ) : (
            <div className="flex items-center justify-between p-3 rounded-lg" style={{ background: 'var(--neutral-0)', border: '1px solid var(--neutral-200)' }}>
              <div>
                <p className="text-sm font-medium" style={{ color: 'var(--neutral-900)' }}>{formData.selectedVenue.name}</p>
                {formData.selectedVenue.address && (
                  <p className="text-xs" style={{ color: 'var(--neutral-600)' }}>{[formData.selectedVenue.address.addressLocality, formData.selectedVenue.address.addressRegion].filter(Boolean).join(', ')}</p>
                )}
              </div>
              <button
                type="button"
                className="text-base leading-none px-1" style={{ color: 'var(--neutral-600)' }}
                onClick={() => { onUpdateFormData({ selectedVenue: null }); setVenueLocked(false); }}
                aria-label="Clear selected venue"
              >
                ×
              </button>
            </div>
          )}
          {errors.selectedVenue && (
            <p className="text-sm text-red-600">{errors.selectedVenue}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="eventDate" className="text-sm font-medium flex items-center gap-2">
            <Calendar className="w-4 h-4" />
            Date *
          </Label>
          <Input
            id="eventDate"
            type="date"
            value={formData.eventDate}
            onChange={handleDateChange}
            className="w-full"
            max={todayLocalYmd()}
          />
          {errors.eventDate && (
            <p className="text-sm text-red-600">{errors.eventDate}</p>
          )}
        </div>
      </div>

      {/* Optional opener (3 and 5 minute reviews), same as mobile: adds an Opener page after Artist performance. */}
      {formData.reviewDuration !== '1min' && (
        <div className="space-y-2 md:max-w-sm">
          <Label className="text-sm font-medium">Opener (optional)</Label>
          {formData.selectedOpener ? (
            <div className="flex items-center justify-between p-3 rounded-lg" style={{ background: 'var(--neutral-0)', border: '1px solid var(--neutral-200)' }}>
              <p className="text-sm font-medium" style={{ color: 'var(--neutral-900)' }}>{formData.selectedOpener.name}</p>
              <button
                type="button"
                className="text-base leading-none px-1" style={{ color: 'var(--neutral-600)' }}
                onClick={() => onUpdateFormData({ selectedOpener: null, openerRating: 0, openerFeedback: '' })}
                aria-label="Clear opener"
              >
                ×
              </button>
            </div>
          ) : (
            <ArtistSearchBox
              onArtistSelect={(artist) => {
                // The headliner can't also be the opener (reviews_opener_check).
                if (artist.id && artist.id === formData.selectedArtist?.id) return;
                onUpdateFormData({ selectedOpener: artist });
              }}
              placeholder="Who opened?"
              className="w-full"
            />
          )}
        </div>
      )}

      {/* Summary */}
      {formData.selectedArtist && formData.selectedVenue && formData.eventDate && (
        <div className="mt-6 p-4 rounded-lg" style={{ background: 'var(--neutral-0)', border: '1px solid var(--neutral-200)' }}>
          <h3 className="font-medium mb-2" style={{
            color: 'var(--neutral-600)',
            fontFamily: 'var(--font-family)',
            fontSize: 'var(--typography-body-size, 20px)',
            fontWeight: 'var(--typography-body-weight, 500)',
            lineHeight: 'var(--typography-body-line-height, 1.5)'
          }}>Your show</h3>
          <div style={{
            color: 'var(--neutral-900)',
            fontFamily: 'var(--font-family)',
            fontSize: 'var(--typography-meta-size, 16px)',
            fontWeight: 'var(--typography-meta-weight, 500)',
            lineHeight: 'var(--typography-meta-line-height, 1.5)'
          }}>
            <p style={{
              fontFamily: 'var(--font-family)',
              fontSize: 'var(--typography-meta-size, 16px)',
              lineHeight: 'var(--typography-meta-line-height, 1.5)'
            }}>
              <button
                className="font-bold hover:underline cursor-pointer"
                style={{
                  fontFamily: 'var(--font-family)',
                  fontSize: 'var(--typography-meta-size, 16px)',
                  fontWeight: 'var(--typography-bold-weight, 700)',
                  lineHeight: 'var(--typography-meta-line-height, 1.5)'
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const ev = new CustomEvent('open-artist-card', { 
                    detail: { 
                      artistId: formData.selectedArtist?.id, 
                      artistName: formData.selectedArtist?.name 
                    } 
                  });
                  window.dispatchEvent(ev);
                }}
                aria-label={`View artist ${formData.selectedArtist.name}`}
              >
                {formData.selectedArtist.name}
              </button>
            </p>
            <p style={{
              fontFamily: 'var(--font-family)',
              fontSize: 'var(--typography-meta-size, 16px)',
              lineHeight: 'var(--typography-meta-line-height, 1.5)'
            }}>
              at{' '}
              <span
                className="font-bold hover:underline cursor-pointer"
                style={{
                  fontFamily: 'var(--font-family)',
                  fontSize: 'var(--typography-meta-size, 16px)',
                  fontWeight: 'var(--typography-bold-weight, 700)',
                  lineHeight: 'var(--typography-meta-line-height, 1.5)',
                }}
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const ev = new CustomEvent('open-venue-card', {
                    detail: {
                      venueId: formData.selectedVenue?.id,
                      venueName: formData.selectedVenue?.name,
                    },
                  });
                  window.dispatchEvent(ev);
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  e.stopPropagation();
                  const ev = new CustomEvent('open-venue-card', {
                    detail: {
                      venueId: formData.selectedVenue?.id,
                      venueName: formData.selectedVenue?.name,
                    },
                  });
                  window.dispatchEvent(ev);
                }}
                aria-label={`View venue ${formData.selectedVenue.name}`}
              >
                {formData.selectedVenue.name}
              </span>
            </p>
            <p style={{
              fontFamily: 'var(--font-family)',
              fontSize: 'var(--typography-meta-size, 16px)',
              lineHeight: 'var(--typography-meta-line-height, 1.5)'
            }}>on {new Date(formData.eventDate + 'T12:00:00').toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric'
            })}</p>
          </div>
        </div>
      )}

      {/* Setlist Modal */}
    </div>
  );
}
