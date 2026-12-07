const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const { getSupabaseConfig } = require('./config/apiKeys');
const { createRateLimiter } = require('./middleware/rateLimiter');
const { validateBody, validateQuery, validateParams } = require('./middleware/validateInput');
const { createSanitizationMiddleware } = require('./middleware/sanitizeInput');
const { requireAuth, requireSelfUserId } = require('./middleware/requireAuth');
const {
  streamingProfileUploadSchema,
  streamingProfileGetQuerySchema,
  streamingProfileDeleteSchema,
  serviceParamSchema,
} = require('./validation/schemas');

const router = express.Router();

const supabaseConfig = getSupabaseConfig('anon', false);
const supabaseAnon = supabaseConfig ? createClient(supabaseConfig.url, supabaseConfig.key) : null;

/** Security: Supabase client scoped to the caller JWT so RLS enforces auth.uid(). */
function createUserSupabaseClient(req) {
  if (!supabaseConfig || !req.authToken) {
    return null;
  }
  return createClient(supabaseConfig.url, supabaseConfig.key, {
    global: { headers: { Authorization: `Bearer ${req.authToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const sanitize = createSanitizationMiddleware({ sanitizeBody: true, sanitizeQuery: true });

// POST /api/user/streaming-profile - Upload streaming profile data
router.post('/api/user/streaming-profile',
  sanitize,
  createRateLimiter('strict'),
  requireAuth,
  validateBody(streamingProfileUploadSchema),
  requireSelfUserId('body'),
  async (req, res) => {
    try {
      const supabase = createUserSupabaseClient(req);
      if (!supabase) {
        return res.status(503).json({
          success: false,
          error: 'Database service unavailable'
        });
      }

      const { service, data } = req.body;
      const userId = req.user.id;

    // Normalize profile_data so capture_streaming_music_data trigger can process it.
    // Apple Music sends { id, attributes: { name, genreNames } }; trigger expects { name, id, genres }.
    let normalizedData = data;
    if (service === 'apple-music' && data?.topArtists) {
      normalizedData = {
        ...data,
        topArtists: data.topArtists.map((a) => ({
          name: a?.name ?? a?.attributes?.name ?? '',
          id: a?.id ?? '',
          genres: a?.genres ?? a?.attributes?.genreNames ?? [],
        })),
      };
    }

    const profileData = {
      user_id: userId || null,
      service_type: service,
      profile_data: normalizedData,
      last_updated: new Date().toISOString(),
      sync_status: 'completed'
    };

    // Check if profile already exists for this user/service
    const { data: existingProfile, error: fetchError } = await supabase
      .from('streaming_profiles')
      .select('id')
      .eq('user_id', userId)
      .eq('service_type', service)
      .single();

    if (fetchError && fetchError.code !== 'PGRST116') { // PGRST116 = no rows returned
      console.error('Error checking existing profile:', fetchError);
      return res.status(500).json({
        error: 'Database error while checking existing profile'
      });
    }

    let result;
    if (existingProfile) {
      // Update existing profile
      const { data: updatedProfile, error: updateError } = await supabase
        .from('streaming_profiles')
        .update(profileData)
        .eq('id', existingProfile.id)
        .select()
        .single();

      if (updateError) {
        console.error('Error updating profile:', updateError);
        return res.status(500).json({
          error: 'Failed to update streaming profile'
        });
      }

      result = updatedProfile;
    } else {
      // Create new profile
      const { data: newProfile, error: insertError } = await supabase
        .from('streaming_profiles')
        .insert(profileData)
        .select()
        .single();

      if (insertError) {
        console.error('Error creating profile:', insertError);
        return res.status(500).json({
          error: 'Failed to create streaming profile'
        });
      }

      result = newProfile;
    }

    // Also update user's music_streaming_profile field if userId is provided
    if (userId) {
      const profileUrl = service === 'spotify' 
        ? data.external_urls?.spotify || `spotify:user:${userId}`
        : data.storefront ? `apple-music:${data.storefront}` : 'apple-music';

      const { error: userUpdateError } = await supabase
        .from('users')
        .update({ music_streaming_profile: profileUrl })
        .eq('user_id', userId);

      if (userUpdateError) {
        console.warn('Warning: Failed to update user profile with streaming URL:', userUpdateError);
        // Don't fail the request for this
      }
    }

    res.json({
      success: true,
      profile: {
        id: result.id,
        service: result.service_type,
        lastUpdated: result.last_updated,
        syncStatus: result.sync_status
      }
    });

  } catch (error) {
    console.error('Streaming profile upload error:', error);
    res.status(500).json({
      error: 'Internal server error'
    });
  }
});

// GET /api/user/streaming-profile/:service - Get streaming profile data
router.get('/api/user/streaming-profile/:service',
  sanitize,
  createRateLimiter('moderate'),
  requireAuth,
  validateParams({ service: serviceParamSchema }),
  validateQuery(streamingProfileGetQuerySchema),
  requireSelfUserId('query'),
  async (req, res) => {
    try {
      const supabase = createUserSupabaseClient(req);
      if (!supabase) {
        return res.status(503).json({
          success: false,
          error: 'Database service unavailable'
        });
      }

      const { service } = req.params;
      const userId = req.user.id;

    const { data: profile, error } = await supabase
      .from('streaming_profiles')
      .select('*')
      .eq('user_id', userId)
      .eq('service_type', service)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return res.status(404).json({
          error: 'Profile not found'
        });
      }
      console.error('Error fetching profile:', error);
      return res.status(500).json({
        error: 'Failed to fetch streaming profile'
      });
    }

    res.json({
      success: true,
      profile: {
        id: profile.id,
        service: profile.service_type,
        data: profile.profile_data,
        lastUpdated: profile.last_updated,
        syncStatus: profile.sync_status
      }
    });

  } catch (error) {
    console.error('Streaming profile fetch error:', error);
    res.status(500).json({
      error: 'Internal server error'
    });
  }
});

// DELETE /api/user/streaming-profile/:service - Delete streaming profile data
router.delete('/api/user/streaming-profile/:service',
  sanitize,
  createRateLimiter('strict'),
  requireAuth,
  validateParams({ service: serviceParamSchema }),
  validateBody(streamingProfileDeleteSchema),
  requireSelfUserId('body'),
  async (req, res) => {
    try {
      const supabase = createUserSupabaseClient(req);
      if (!supabase) {
        return res.status(503).json({
          success: false,
          error: 'Database service unavailable'
        });
      }

      const { service } = req.params;
      const userId = req.user.id;

    const { error } = await supabase
      .from('streaming_profiles')
      .delete()
      .eq('user_id', userId)
      .eq('service_type', service);

    if (error) {
      console.error('Error deleting profile:', error);
      return res.status(500).json({
        error: 'Failed to delete streaming profile'
      });
    }

    res.json({
      success: true,
      message: 'Streaming profile deleted successfully'
    });

  } catch (error) {
    console.error('Streaming profile delete error:', error);
    res.status(500).json({
      error: 'Internal server error'
    });
  }
});

// GET /api/streaming-profiles/stats - Get aggregated stats (admin/internal; requires auth)
router.get('/api/streaming-profiles/stats',
  sanitize,
  createRateLimiter('moderate'),
  requireAuth,
  async (req, res) => {
    const supabase = createUserSupabaseClient(req);
    if (!supabase) {
      return res.status(503).json({
        success: false,
        error: 'Database service unavailable'
      });
    }

    try {
      const { data: profiles, error } = await supabase
        .from('streaming_profiles')
        .select('service_type, profile_data, last_updated');

      if (error) {
        console.error('Error fetching profile stats:', error);
        return res.status(500).json({
          success: false,
          error: 'Failed to fetch streaming profile statistics'
        });
      }

      // Aggregate stats
      const stats = {
        totalProfiles: profiles.length,
        // Keys are artist/genre names from user data: prototype-less maps so a name like
        // "__proto__" or "constructor" is just a key, never the object's prototype.
        serviceBreakdown: Object.create(null),
        recentSyncs: 0,
        topGenres: Object.create(null),
        topArtists: Object.create(null)
      };

      const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

      profiles.forEach(profile => {
        // Service breakdown
        stats.serviceBreakdown[profile.service_type] = 
          (stats.serviceBreakdown[profile.service_type] || 0) + 1;

        // Recent syncs
        if (new Date(profile.last_updated) > oneWeekAgo) {
          stats.recentSyncs++;
        }

        // Extract genres and artists from profile data
        if (profile.profile_data && profile.profile_data.topGenres) {
          profile.profile_data.topGenres.forEach(genre => {
            stats.topGenres[genre] = (stats.topGenres[genre] || 0) + 1;
          });
        }

        if (profile.profile_data && profile.profile_data.topArtists) {
          profile.profile_data.topArtists.slice(0, 5).forEach(artist => {
            const artistName = artist.name || artist.attributes?.name;
            if (artistName) {
              stats.topArtists[artistName] = (stats.topArtists[artistName] || 0) + 1;
            }
          });
        }
      });

      // Sort and limit top items
      stats.topGenres = Object.entries(stats.topGenres)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 10)
        .reduce((obj, [key, value]) => {
          obj[key] = value;
          return obj;
        }, Object.create(null));

      stats.topArtists = Object.entries(stats.topArtists)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 10)
        .reduce((obj, [key, value]) => {
          obj[key] = value;
          return obj;
        }, Object.create(null));

      res.json({
        success: true,
        stats
      });

    } catch (error) {
      console.error('Streaming profile stats error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error'
      });
    }
});

module.exports = router;
