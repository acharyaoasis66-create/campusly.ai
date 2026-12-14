import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { CAMPUS_IMAGES, EMPTY_REACTIONS } from './constants';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { UserProfile } from '../types/campusly';

/**
 * User-triggered, guarded starter campus pack.
 * Never runs automatically on mount; clearly labels sample opportunities with isSampleListing: true.
 */
export async function seedStarterCampusContent(user: UserProfile): Promise<boolean> {
  const sentinelId = `seed_v2_${user.uid}`;
  try {
    const existing = await getDoc(doc(db, 'posts', sentinelId));
    if (existing.exists()) {
      return false;
    }

    const collegeName = user.college || 'Campusly Commons';
    const uidPrefix = user.uid.slice(0, 6);
    const avatarUrl = user.avatarUrl || CAMPUS_IMAGES.studentAvatar;

    // Batch 1: Profile starter photos (if blank) + 4 diverse posts (single photo, 3-photo gallery, poll, link)
    const batch1 = writeBatch(db);

    if (!user.avatarUrl || !user.coverUrl) {
      batch1.update(doc(db, 'users', user.uid), {
        avatarUrl: user.avatarUrl || CAMPUS_IMAGES.studentAvatar,
        coverUrl: user.coverUrl || CAMPUS_IMAGES.heroQuad,
        updatedAt: serverTimestamp(),
      });
    }

    // 1a. Hero single-photo post (sentinel)
    batch1.set(doc(db, 'posts', sentinelId), {
      authorId: user.uid,
      authorUsername: user.username,
      authorDisplayName: user.displayName,
      authorAvatarUrl: avatarUrl,
      authorCollege: collegeName,
      communityId: null,
      communityName: null,
      feedScope: 'public',
      type: 'image',
      content:
        'Golden hour on the main quad before evening lab. Drop your favorite study spots, club nights, or project demos below!',
      imageUrls: [CAMPUS_IMAGES.heroQuad],
      linkUrl: '',
      linkTitle: '',
      pollOptions: [],
      pollTotalVotes: 0,
      reactionCounts: { ...EMPTY_REACTIONS, celebrate: 2, love: 1 },
      commentsCount: 0,
      isEdited: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 1b. Multi-photo 3-image campus life showcase post
    batch1.set(doc(db, 'posts', `seed_v2_gallery_${uidPrefix}`), {
      authorId: user.uid,
      authorUsername: user.username,
      authorDisplayName: user.displayName,
      authorAvatarUrl: avatarUrl,
      authorCollege: collegeName,
      communityId: null,
      communityName: null,
      feedScope: 'public',
      type: 'image',
      content:
        'Weekend sprint across campus: espresso study tables in the morning, late-afternoon coding desk, and quiet stacks in the main library.',
      imageUrls: [
        CAMPUS_IMAGES.coffeeStudy,
        CAMPUS_IMAGES.codingDesk,
        CAMPUS_IMAGES.studyLibrary,
      ],
      linkUrl: '',
      linkTitle: '',
      pollOptions: [],
      pollTotalVotes: 0,
      reactionCounts: { ...EMPTY_REACTIONS, like: 3, wow: 1 },
      commentsCount: 0,
      isEdited: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 1c. Interactive Poll post
    batch1.set(doc(db, 'posts', `seed_v2_poll_${uidPrefix}`), {
      authorId: user.uid,
      authorUsername: user.username,
      authorDisplayName: user.displayName,
      authorAvatarUrl: avatarUrl,
      authorCollege: collegeName,
      communityId: null,
      communityName: null,
      feedScope: 'campus',
      type: 'poll',
      content: 'Where are we hosting Friday study jam and demo night this week?',
      imageUrls: [],
      linkUrl: '',
      linkTitle: '',
      pollOptions: [
        { id: 'opt_0', text: 'Main Library Quiet Commons', votes: 0 },
        { id: 'opt_1', text: 'Brickhouse Campus Coffee Lounge', votes: 0 },
        { id: 'opt_2', text: 'Innovation Hall Hackathon Studio', votes: 0 },
        { id: 'opt_3', text: 'Outside on the South Quad', votes: 0 },
      ],
      pollTotalVotes: 0,
      reactionCounts: { ...EMPTY_REACTIONS, like: 1 },
      commentsCount: 0,
      isEdited: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 1d. Link post
    batch1.set(doc(db, 'posts', `seed_v2_link_${uidPrefix}`), {
      authorId: user.uid,
      authorUsername: user.username,
      authorDisplayName: user.displayName,
      authorAvatarUrl: avatarUrl,
      authorCollege: collegeName,
      communityId: null,
      communityName: null,
      feedScope: 'public',
      type: 'link',
      content:
        'Compiled our semester open-source student project showcase & study resources guide for anyone looking for weekend hackathon inspiration.',
      imageUrls: [],
      linkUrl: 'https://github.com/explore',
      linkTitle: 'Open-Source Student Projects & Campus Templates',
      pollOptions: [],
      pollTotalVotes: 0,
      reactionCounts: { ...EMPTY_REACTIONS, celebrate: 1 },
      commentsCount: 0,
      isEdited: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch1.commit();

    // Batch 2: Photo-backed Communities + Study Spaces
    const batch2 = writeBatch(db);
    const comm1Id = `comm_systems_${uidPrefix}`;
    const comm2Id = `comm_photo_${uidPrefix}`;
    const comm3Id = `comm_coffee_${uidPrefix}`;

    batch2.set(doc(db, 'communities', comm1Id), {
      name: 'Systems & Hackathon Builders',
      description:
        'Weekly build nights, architecture critiques, and weekend hackathon team formation for student engineers.',
      category: 'Programming',
      college: collegeName,
      coverUrl: CAMPUS_IMAGES.hackathonStudio,
      isPrivate: false,
      ownerId: user.uid,
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'communities', comm1Id, 'members', user.uid), {
      userId: user.uid,
      role: 'owner',
      displayName: user.displayName,
      username: user.username,
      avatarUrl,
      joinedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'communities', comm2Id), {
      name: 'Analog Photo & Zine Collective',
      description:
        '35mm film walks around the quad, darkroom tips, editorial layouts, and student zine swaps.',
      category: 'Design & Photo',
      college: collegeName,
      coverUrl: CAMPUS_IMAGES.designClub,
      isPrivate: false,
      ownerId: user.uid,
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'communities', comm2Id, 'members', user.uid), {
      userId: user.uid,
      role: 'owner',
      displayName: user.displayName,
      username: user.username,
      avatarUrl,
      joinedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'communities', comm3Id), {
      name: 'Campus Coffee & Co-Working Club',
      description:
        'Meet classmates between lectures for quiet focus sprints, latte ratings, and peer accountability.',
      category: 'Academics',
      college: collegeName,
      coverUrl: CAMPUS_IMAGES.coffeeStudy,
      isPrivate: false,
      ownerId: user.uid,
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'communities', comm3Id, 'members', user.uid), {
      userId: user.uid,
      role: 'owner',
      displayName: user.displayName,
      username: user.username,
      avatarUrl,
      joinedAt: serverTimestamp(),
    });

    const study1Id = `study_algos_${uidPrefix}`;
    batch2.set(doc(db, 'studySpaces', study1Id), {
      subject: 'Computer Science',
      courseCode: 'CS 261',
      title: 'Algorithms, Graphs & Interview Prep',
      description:
        'Peer notes, whiteboard walkthroughs, and collaborative Q&A for graph theory, dynamic programming, and technical interviews.',
      college: collegeName,
      creatorId: user.uid,
      creatorName: user.displayName,
      createdAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'studySpaces', study1Id, 'resources', `res_dijkstra_${uidPrefix}`), {
      authorId: user.uid,
      authorName: user.displayName,
      title: 'Shortest Paths & MST Cheat Sheet',
      description: 'Concise visual summary of Dijkstra, Bellman-Ford, and Kruskal with time complexity proofs.',
      type: 'notes',
      topic: 'Graph Algorithms',
      url: '',
      createdAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'studySpaces', study1Id, 'questions', `q_dp_${uidPrefix}`), {
      authorId: user.uid,
      authorName: user.displayName,
      title: 'How to recognize when a problem needs 2D DP vs greedy?',
      body: 'Walking through interval scheduling vs edit distance for Friday review—what heuristics work best for you?',
      resolved: false,
      answersCount: 0,
      createdAt: serverTimestamp(),
    });

    await batch2.commit();

    // Batch 3: Second Study Space + Sample Opportunities + Scheduled Campus Events
    const batch3 = writeBatch(db);
    const study2Id = `study_design_${uidPrefix}`;
    batch3.set(doc(db, 'studySpaces', study2Id), {
      subject: 'Design & HCI',
      courseCode: 'DES 140',
      title: 'Human-Centered Design & Typography',
      description:
        'Critique threads, Figma component checklists, and reading notes for product design students.',
      college: collegeName,
      creatorId: user.uid,
      creatorName: user.displayName,
      createdAt: serverTimestamp(),
    });

    batch3.set(doc(db, 'opportunities', `opp_sample_intern_${uidPrefix}`), {
      title: 'Sample: Summer Product Engineering Fellowship',
      organization: 'OpenCampus Labs (Sample Listing)',
      category: 'internship',
      description:
        'Sample listing demonstrating Campusly internship tracking. Build real-time collaborative web tools alongside student mentors over a 10-week summer cohort.',
      eligibility: 'Undergraduate Sophomores & Juniors in CS or Design',
      deadline: '2027-02-15',
      applyUrl: '',
      location: 'San Francisco / Hybrid',
      isRemote: true,
      isSampleListing: true,
      creatorId: user.uid,
      createdAt: serverTimestamp(),
    });

    batch3.set(doc(db, 'opportunities', `opp_sample_hack_${uidPrefix}`), {
      title: 'Sample: Spring Civic Tech Student Hackathon',
      organization: 'University Builders Guild (Sample Listing)',
      category: 'hackathon',
      description:
        'Sample listing for a 36-hour campus hackathon focused on accessibility, campus transit, and sustainability tools.',
      eligibility: 'All enrolled university students',
      deadline: '2027-01-28',
      applyUrl: '',
      location: `${collegeName} Innovation Hall`,
      isRemote: false,
      isSampleListing: true,
      creatorId: user.uid,
      createdAt: serverTimestamp(),
    });

    const threeDaysOut = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
    const sixDaysOut = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);

    const evt1Id = `evt_demo_night_${uidPrefix}`;
    batch3.set(doc(db, 'events', evt1Id), {
      title: 'Friday Night Student Demo & Study Jam',
      description:
        'Bring a side project, midterms problem set, or camera roll. Espresso and lightning demos start at 6:30 PM.',
      category: 'Social & Academic',
      college: collegeName,
      location: 'Main Library Commons · Room 204',
      isVirtual: false,
      startsAt: threeDaysOut,
      endsAt: '',
      organizerId: user.uid,
      organizerName: user.displayName,
      communityId: comm1Id,
      rsvpCount: 1,
      createdAt: serverTimestamp(),
    });
    batch3.set(doc(db, 'events', evt1Id, 'rsvps', user.uid), {
      userId: user.uid,
      displayName: user.displayName,
      status: 'going',
      createdAt: serverTimestamp(),
    });

    const evt2Id = `evt_photowalk_${uidPrefix}`;
    batch3.set(doc(db, 'events', evt2Id), {
      title: 'Golden Hour 35mm Quad Photo Walk',
      description:
        'Meet by the brick archway for an hour of golden-hour portraits, campus architecture shots, and zine layout chat.',
      category: 'Club Meetup',
      college: collegeName,
      location: 'South Quad Archway',
      isVirtual: false,
      startsAt: sixDaysOut,
      endsAt: '',
      organizerId: user.uid,
      organizerName: user.displayName,
      communityId: comm2Id,
      rsvpCount: 1,
      createdAt: serverTimestamp(),
    });
    batch3.set(doc(db, 'events', evt2Id, 'rsvps', user.uid), {
      userId: user.uid,
      displayName: user.displayName,
      status: 'going',
      createdAt: serverTimestamp(),
    });

    await batch3.commit();
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seedStarterCampusContent');
  }
}
